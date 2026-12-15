// Copyright 2026 Dennis L. Brandl
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// The import of one workflow package (.WFmasterX) into a library: the body of
// POST /api/v2/packages/import, callable from other server code (the Buzz proxy).

import { specReadDao } from '../dao/specReadDao'
import { v2ErrorBody } from '../errors/v2'
import type { V2Session } from '../middleware/v2/permissions'
import { loadPrincipal, canSee, editLockedStates } from '../authz/policy'
import { runBatchSave, Phase1Error, Phase2Error } from '../batchSave'
import { readSafeZip, SafeZipError } from './safeZipReader'
import { parseWorkflowEnvelope, EnvelopeParseError } from './parseEnvelope'
import { buildImportBatch } from './buildImportBatch'
import { insertImportImages, ImportImageMissingError } from './insertImportImages'
import { injectSpecImagesAsDataUris } from './injectSpecImages'
import { injectWorkflowEnvSpecIds } from './injectWorkflowEnvSpecIds'
import { injectEmbeddedWorkflowSpecIds } from './injectEmbeddedWorkflowSpecIds'
import { importLibrariesFromZip } from './importLibrariesFromZip'
import { withTransaction } from '../lib/db'

export type PackageImportStatus = 403 | 404 | 409 | 413 | 422 | 500

/** An import that was refused. `status` and `body` are what the HTTP route answers with. */
export class PackageImportError extends Error {
  constructor(
    public status: PackageImportStatus,
    public body: Record<string, unknown>,
  ) {
    super(`${body.code ?? 'package_import'}`)
    this.name = 'PackageImportError'
  }
}

/** Thrown with `failOnWarnings` when the import would have skipped something. Nothing stays imported. */
export class ImportWarningsError extends Error {
  constructor(public warnings: string[]) {
    super('import_warnings')
    this.name = 'ImportWarningsError'
  }
}

export interface PackageImportResult {
  rootSpecId: string
  specCount: number
  imageCount: number
  envLibrariesCreated: number
  envLibrariesReused: number
  actionLibrariesCreated: number
  actionLibrariesReused: number
  /** Everything the import SKIPPED rather than failed on: unimportable sibling libraries, unresolvable env-library links. */
  warnings: string[]
}

/** HTTP status for a SafeZipError: 413 when a size or count limit was passed, 422 for anything else. */
export function safeZipErrorStatus(err: SafeZipError): 413 | 422 {
  return err.code === 'zip_too_large' ||
    err.code === 'zip_total_too_large' ||
    err.code === 'zip_entry_too_large' ||
    err.code === 'zip_too_many_entries' ||
    err.code === 'too_many_images'
    ? 413
    : 422
}

/**
 * Imports one workflow package into `targetLibraryId` as `session`'s user. All writes happen in one
 * transaction. Refusals are thrown as PackageImportError; with `failOnWarnings`, any warning is thrown
 * as ImportWarningsError from inside the transaction, so nothing stays imported.
 */
export async function importWorkflowPackage(args: {
  bytes: Buffer
  targetLibraryId: string
  session: V2Session
  failOnWarnings?: boolean
}): Promise<PackageImportResult> {
  const { session, targetLibraryId } = args
  const ctx = { sessionUserId: session.userId }

  const lib = await specReadDao.getLibrary(ctx, targetLibraryId)
  if (!lib) throw new PackageImportError(404, v2ErrorBody('not_found'))
  // Visibility is enforced by specReadDao.getLibrary (canSee) above; the write
  // right is enforced downstream by runBatchSave (canDo 'edit', Phase 2a Task 5).

  // Buffer + safe zip read
  const buffer = args.bytes
  let safeZip
  try {
    safeZip = await readSafeZip(buffer)
  } catch (err) {
    if (err instanceof SafeZipError) {
      throw new PackageImportError(safeZipErrorStatus(err), { code: err.code, ...(err.extra ?? {}) })
    }
    throw err
  }

  // Parse the JSON envelope
  let plan
  try {
    plan = parseWorkflowEnvelope(safeZip.jsonText)
  } catch (err) {
    if (err instanceof EnvelopeParseError) {
      throw new PackageImportError(422, { code: err.code, ...(err.extra ?? {}) })
    }
    throw err
  }

  // Tolerate missing image bytes. Some packages ship without an images/ folder
  // (or with only a subset of the referenced files). Rather than 422 the whole
  // import, drop the imageRefs whose bytes aren't in the ZIP and patch the
  // form-element src to empty so the editor renders the upload placeholder.
  // The runtime sees an empty src and behaves the same way it would if the
  // user never set the image.
  const availableFilenames = new Set<string>(safeZip.images.map((i) => i.filename))
  const missingFilenames = new Set<string>()
  for (const ref of plan.imageRefs) {
    const directHit = availableFilenames.has(ref.filename)
    const specPrefixed = availableFilenames.has(`${ref.specSourceId}-${ref.filename}`)
    let suffixHit = false
    if (!directHit && !specPrefixed) {
      const suffix = `-${ref.filename}`
      for (const fn of availableFilenames) {
        if (fn.endsWith(suffix)) {
          suffixHit = true
          break
        }
      }
    }
    if (!directHit && !specPrefixed && !suffixHit) missingFilenames.add(ref.filename)
  }
  if (missingFilenames.size > 0) {
    plan.imageRefs = plan.imageRefs.filter((r) => !missingFilenames.has(r.filename))
    for (const spec of plan.specs) {
      let parsed: unknown
      try {
        parsed = JSON.parse(spec.dataJson)
      } catch {
        continue
      }
      if (clearMissingImageSrcs(parsed, missingFilenames)) {
        spec.dataJson = JSON.stringify(parsed)
      }
    }
  }

  // Mirror the surviving image bytes into spec.data.images as base64 data URIs.
  // The editor renders images out of that map (the upload-flow source of truth);
  // the legacy image_blob/image tables populated by insertImportImages below are
  // the runtime contract path. Both must be kept in sync on import.
  injectSpecImagesAsDataUris(plan, safeZip.images)

  // Pre-load principal + locked OUTSIDE the transaction.
  // Both use rawQuery which deadlocks inside pglite.transaction(); loading them
  // here lets every read inside the outer TX use the connection-scoped q only.
  const principal = await loadPrincipal(session.userId)
  if (!principal) throw new PackageImportError(404, v2ErrorBody('not_found'))
  const locked = await editLockedStates()

  // Single-transaction import: all writes (env/action libraries, workflow
  // specs, image rows) are wrapped in ONE withTransaction so any failure
  // rolls back ALL of them atomically. The old three-transaction design
  // left orphaned libraries and specs on partial failure.
  let importOutcome: {
    newRootId: string | null
    imageInsertCount: number
    specCount: number
    summary: Awaited<ReturnType<typeof importLibrariesFromZip>>
  }

  try {
    importOutcome = await withTransaction(async (q) => {
      // Step 1: Auto-create env + action libraries from the ZIP siblings.
      // Uses the outer q so a downstream failure rolls them back.
      const summary = await importLibrariesFromZip(
        {
          userId: session.userId,
          teamId: lib.teamId,
          envLibraryJsons: safeZip.envLibraries,
          actionLibraryJsons: safeZip.actionLibraries,
        },
        q,
      )

      // Step 2: Remap each workflow's `_pendingEnvironmentSpecs[]` (carried by
      //    the parser) to the freshly-created or pre-existing env spec ids and
      //    write them to `data.environmentSpecIds`. The editor renders attached
      //    env chips out of that field — the library-level
      //    specification_environment row alone is not enough.
      injectWorkflowEnvSpecIds(plan, summary.envSpecIdsByLibraryAndName)

      // Step 3: Resolve v7 pending env-library links by name → id and merge
      //    into plan.specEnvs so buildImportBatch picks them up.
      const resolvedSpecEnvs = [...plan.specEnvs]
      for (const link of plan.pendingEnvLibraryLinks) {
        const libraryId = summary.envLibraryIdsByName.get(link.libraryName)
        if (!libraryId) {
          // No matching JSON in environments/ — the link cannot be resolved. Surfaced
          // as a warning instead of dropping silently (audit item 3).
          summary.warnings.push(
            `Environment link to library "${link.libraryName}" dropped: no matching JSON in the package's environments/ folder`,
          )
          continue
        }
        resolvedSpecEnvs.push({
          specSourceId: link.specSourceId,
          environmentLibraryId: libraryId,
        })
      }
      const resolvedPlan = { ...plan, specEnvs: resolvedSpecEnvs }

      // Step 4: Build the workflow batch. Seed the name deduper with the root
      //    specs already in the target library so a re-import of a workflow
      //    that already exists lands as a renamed copy instead of 409-ing on
      //    specification_root_name_unique.
      //    Uses q (not rawQuery) — rawQuery would deadlock on PGlite inside TX.
      const existingRoots = await q<{ name: string; version: string }>(
        'SELECT name, version FROM "specification" WHERE "libraryId" = $1 AND "parentSpecificationId" IS NULL',
        [targetLibraryId],
      )
      const { batch, idMap, imageInserts } = buildImportBatch(resolvedPlan, targetLibraryId, existingRoots)

      // Re-inject embeddedWorkflowSpecId into each workflowProxy node's data.
      // parseEnvelope strips that field into proxyRefs[] for clean DB
      // serialization; the canvas double-click handler reads
      // node.data.embeddedWorkflowSpecId to navigate into an embedded
      // sub-workflow, so it must be present in the persisted spec data.
      injectEmbeddedWorkflowSpecIds(batch)

      // Step 5: For env links that came from the legacy v3 envelopes, drop ones
      //    whose env library is not visible to the importing user (the same
      //    defensive filter as before). Uses q for the library lookup (same
      //    reasons as above: deadlock + atomicity). canSee uses the pre-loaded
      //    principal which was resolved outside the TX.
      if (plan.specEnvs.length > 0) {
        const visibleEnvIds = new Set<string>()
        // Env libs we just created are visible to this user by definition.
        for (const id of summary.envLibraryIdsByName.values()) visibleEnvIds.add(id)
        for (const e of batch.specEnvs) {
          if (visibleEnvIds.has(e.environmentLibraryId)) continue
          const rows = await q<{ teamId: string | null; entityType: string }>(
            'SELECT "teamId", "entityType" FROM "library" WHERE id = $1',
            [e.environmentLibraryId],
          )
          const envLib = rows[0]
          if (envLib && envLib.entityType === 'environment' && canSee(principal, envLib)) {
            visibleEnvIds.add(e.environmentLibraryId)
          }
        }
        batch.specEnvs = batch.specEnvs.filter((e) => visibleEnvIds.has(e.environmentLibraryId))
      }

      // Step 6: Batch-save workflow specs inside the outer TX.
      // Phase1Error / Phase2Error propagate — runBatchSave does NOT catch them
      // when externalQ is provided, so the TX rolls back on any failure.
      // IMPORTANT: capture the return value. When BatchSaveRequest.safeParse
      // fails (malformed/legacy package with e.g. an out-of-enum state value),
      // runBatchSave RETURNS { status: 422, body } before reaching the externalQ
      // branch — it does NOT throw. Converting to Phase1Error here ensures the TX
      // rolls back and the client gets the honest status, not a false 200.
      const bs = await runBatchSave(batch, ctx, {
        externalQ: q,
        externalPrincipal: principal,
        externalLocked: locked,
      })
      if (bs.status !== 200) throw new Phase1Error(bs.status, bs.body)

      // Step 7: Insert image_blob + image rows inside the outer TX.
      // Any ImportImageMissingError propagates and rolls back everything.
      await insertImportImages(imageInserts, safeZip.images, q)

      // A caller that cannot accept a partly imported package (Buzz) stops here. Throwing inside
      // the transaction rolls back the libraries and specifications written above.
      if (args.failOnWarnings && summary.warnings.length > 0) throw new ImportWarningsError([...summary.warnings])

      const sourceRootId = resolvedPlan.specs.find((s) => s.parentSourceId === null)?.sourceId
      const newRootId = sourceRootId ? (idMap.get(sourceRootId) ?? null) : null

      return {
        newRootId,
        imageInsertCount: imageInserts.length,
        specCount: resolvedPlan.specs.length,
        summary,
      }
    })
  } catch (err) {
    // TX rolled back. Convert known import errors to the status and body to answer with.
    if (err instanceof Phase1Error || err instanceof Phase2Error) {
      throw new PackageImportError(err.status as PackageImportStatus, err.body)
    }
    if (err instanceof ImportImageMissingError) {
      throw new PackageImportError(
        422,
        v2ErrorBody('image_not_found', {
          newSpecId: err.newSpecId,
          filename: err.filename,
        }),
      )
    }
    throw err
  }

  return {
    rootSpecId: importOutcome.newRootId ?? '',
    specCount: importOutcome.specCount,
    imageCount: importOutcome.imageInsertCount,
    envLibrariesCreated: importOutcome.summary.envLibrariesCreated,
    envLibrariesReused: importOutcome.summary.envLibrariesReused,
    actionLibrariesCreated: importOutcome.summary.actionLibrariesCreated,
    actionLibrariesReused: importOutcome.summary.actionLibrariesReused,
    warnings: importOutcome.summary.warnings,
  }
}

/**
 * Walk a parsed spec data blob and clear `src` (v7 internal shape) /
 * `image` (v3 inline shape) on any image element whose filename is in
 * `missing`, plus the v2 formDocument shape (see below). Returns true when
 * at least one element was cleared so the caller can re-stringify only when
 * needed. Operates in place on the parsed object.
 */
function clearMissingImageSrcs(parsed: unknown, missing: Set<string>): boolean {
  if (!parsed || typeof parsed !== 'object') return false
  const nodes = (parsed as { nodes?: unknown }).nodes
  if (!Array.isArray(nodes)) return false
  let changed = false

  for (const rawNode of nodes) {
    if (!rawNode || typeof rawNode !== 'object') continue
    const node = rawNode as Record<string, unknown>

    // v7 internal shape: node.data.formLayouts.{phone|tablet|desktop}.elements[].src
    const innerData = node.data as Record<string, unknown> | undefined
    const v7Layouts = innerData?.formLayouts as Record<string, unknown> | undefined
    if (v7Layouts && typeof v7Layouts === 'object') {
      for (const layout of Object.values(v7Layouts)) {
        const elements = (layout as { elements?: unknown }).elements
        if (!Array.isArray(elements)) continue
        for (const el of elements) {
          if (!el || typeof el !== 'object') continue
          const elObj = el as Record<string, unknown>
          if (elObj.type !== 'image') continue
          if (typeof elObj.src !== 'string') continue
          if (!missing.has(elObj.src)) continue
          elObj.src = ''
          changed = true
        }
      }
    }

    // v2 formDocument shape: node.data.formDocument.sections[].rows[].blocks[]
    const v2Doc = innerData?.formDocument as
      | { sections?: Array<{ rows?: Array<{ blocks?: Array<Record<string, unknown>> }> }> }
      | undefined
    if (v2Doc?.sections) {
      for (const section of v2Doc.sections) {
        for (const row of section.rows ?? []) {
          for (const block of row.blocks ?? []) {
            if (block.type !== 'image') continue
            if (typeof block.src !== 'string') continue
            if (!missing.has(block.src)) continue
            // v2 src has minLength:1 — '' would invalidate the document. Use the palette
            // placeholder and drop the dangling imageOid (spec §5).
            block.src = 'No image selected'
            delete block.imageOid
            changed = true
          }
        }
      }
    }

    // v3 inline shape: node.formLayouts[].elements[].image (with stepOid prefix)
    const v3Layouts = node.formLayouts
    if (Array.isArray(v3Layouts)) {
      for (const layout of v3Layouts) {
        const elements = (layout as { elements?: unknown }).elements
        if (!Array.isArray(elements)) continue
        for (const el of elements) {
          if (!el || typeof el !== 'object') continue
          const elObj = el as Record<string, unknown>
          if (elObj.type !== 'image') continue
          if (typeof elObj.image !== 'string') continue
          const stripped = elObj.image.replace(/^[A-Z0-9]+-/, '')
          if (!missing.has(stripped)) continue
          elObj.image = ''
          changed = true
        }
      }
    }
  }
  return changed
}

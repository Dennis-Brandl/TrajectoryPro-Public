// Runs every .WFmasterX in a folder through Mission Designer's own import code: its ZIP reader, its envelope
// parser, its library importers, its form checks and its fixed-button-row checks. Designer's code is used
// here only as a development check; Buzz itself never imports it.
//
// Run from inside MissionDesigner, so that its path aliases and packages resolve:
//   cd MissionDesigner && NODE_PATH=./node_modules npx tsx ../MissionBuzz/scripts/import-check.cts <folder>
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { readSafeZip } from '@/server/packageFormat/safeZipReader'
import { parseWorkflowEnvelope } from '@/server/packageFormat/parseEnvelope'
import { injectWorkflowEnvSpecIds } from '@/server/packageFormat/injectWorkflowEnvSpecIds'
import { importActionLibrary, importEnvironmentLibrary } from '@/lib/import/library-importers'
import { importWorkflow } from '@/lib/import/workflow-importers'
import { validateActionLibrary, validateEnvironmentLibrary, validateWorkflowSpecification } from '@/lib/import/schema-validator'
import { collectFixedBarWarnings } from '@/lib/export/fixed-bar-checks'
import { validateFormDocument, findHiddenRequired, checkJoblessButtons, type FormDocument } from '@mission/form-schema'

async function main() {
  const dir = path.resolve(process.argv[2] ?? '.')
  const files = readdirSync(dir).filter((f) => f.endsWith('.WFmasterX')).sort()
  if (files.length === 0) { console.error('No .WFmasterX files in ' + dir); process.exit(1) }
  let failures = 0
  let warnings = 0
  const fail = (where: string, message: string) => { failures++; console.error('  FAIL  ' + where + ': ' + message) }
  const warn = (where: string, message: string) => { warnings++; console.error('  WARN  ' + where + ': ' + message) }

  for (const file of files) {
    console.log('\n' + file)
    const zip = await readSafeZip(readFileSync(path.join(dir, file)))
    const spec = JSON.parse(zip.jsonText)

    const schema = validateWorkflowSpecification(spec)
    if (!schema.success) { fail('workflow schema', JSON.stringify(schema.errors).slice(0, 600)); continue }

    // What the import route does with the sibling files: a library that fails here is skipped with a warning.
    const specIds = new Map<string, Map<string, string>>()
    const actionNames = new Map<string, Set<string>>()
    for (const lib of zip.actionLibraries) {
      const json = JSON.parse(lib.jsonText)
      const v = validateActionLibrary(json)
      if (!v.success) fail('action library ' + lib.name, JSON.stringify(v.errors).slice(0, 400))
      const r = importActionLibrary(json)
      if ('error' in r) { warn('action library ' + lib.name, 'skipped: ' + r.error); continue }
      if (r.library.name !== lib.name) warn('action library ' + lib.name, 'file name and library name differ (' + r.library.name + ')')
      actionNames.set(lib.name, new Set(r.specifications.map((s) => s.name)))
    }
    for (const lib of zip.envLibraries) {
      const json = JSON.parse(lib.jsonText)
      const v = validateEnvironmentLibrary(json)
      if (!v.success) fail('environment library ' + lib.name, JSON.stringify(v.errors).slice(0, 400))
      const r = importEnvironmentLibrary(json)
      if ('error' in r) { warn('environment library ' + lib.name, 'skipped: ' + r.error); continue }
      if (r.library.name !== lib.name) warn('environment library ' + lib.name, 'file name and library name differ (' + r.library.name + ')')
      specIds.set(lib.name, new Map(r.specifications.map((s, i) => [s.name, 'spec-' + i])))
    }

    const plan = parseWorkflowEnvelope(zip.jsonText)
    const pending = plan.specs.map((s) => (JSON.parse(s.dataJson)._pendingEnvironmentSpecs ?? []).length)
    injectWorkflowEnvSpecIds(plan, specIds)
    plan.specs.forEach((s, i) => {
      const linked = (JSON.parse(s.dataJson).environmentSpecIds ?? []).length
      if (linked !== pending[i]) warn(s.name ?? 'workflow', linked + ' of ' + pending[i] + ' environments linked')
    })
    const embedded = (spec.environment_specifications ?? []).length
    if (pending.reduce((a: number, b: number) => a + b, 0) !== embedded) warn(spec.local_id, 'the envelope carries ' + embedded + ' environments but the importer kept ' + pending.join('+'))

    const imported = importWorkflow(spec)
    if ('error' in imported) { fail('import', imported.error); continue }
    if (imported.nodes.length !== spec.steps.length) fail('import', imported.nodes.length + ' of ' + spec.steps.length + ' steps imported')
    if (imported.edges.length !== spec.connections.length) fail('import', imported.edges.length + ' of ' + spec.connections.length + ' connections imported')
    for (const w of collectFixedBarWarnings(imported.nodes, imported.edges)) warn('fixed button row', w)

    // Every action a step calls is in the environment, and every new action is in its library file.
    for (const env of spec.environment_specifications ?? []) {
      for (const a of env.included_actions) {
        const names = actionNames.get(a.action_library)
        if (names && !names.has(a.action_name)) warn(env.local_id, 'action ' + a.action_name + ' is not in ' + a.action_library)
      }
    }
    // Each action step keeps its action and the values written on its inputs.
    const byLabel = new Map(imported.nodes.map((n) => [String((n.data as Record<string, unknown>).label), n.data as Record<string, any>]))
    for (const step of spec.steps.filter((s: { step_type: string }) => s.step_type === 'ACTION PROXY')) {
      const data = byLabel.get(step.local_id)
      if (!data || !String(data.stepType).startsWith('actionProxy')) { warn(step.local_id, 'not imported as an action step'); continue }
      if (data.actionProxyConfig?.action_name !== step.action_proxy_config.action_name) warn(step.local_id, 'imported without its action')
      for (const p of step.input_parameter_specifications ?? []) {
        const got = (data.inputs ?? []).find((i: { name: string }) => i.name === p.id)
        if (!got) warn(step.local_id, 'input ' + p.id + ' was not imported')
        else if (String(got.value ?? '') !== p.default_value) warn(step.local_id, 'input ' + p.id + ' lost its value')
      }
      if ((data.description ?? '') !== (step.description ?? '')) warn(step.local_id, 'the description changed on import')
    }

    for (const step of spec.steps.filter((s: { form_document?: unknown }) => s.form_document)) {
      const doc = step.form_document as FormDocument
      const where = spec.local_id + ' / ' + step.local_id
      const v = validateFormDocument(doc)
      if (!v.ok) { fail(where, 'form document: ' + JSON.stringify(v.errors).slice(0, 400)); continue }
      for (const p of findHiddenRequired(doc)) warn(where, 'hidden required: ' + p.message)
      for (const p of checkJoblessButtons(doc, 'yesno')) warn(where, 'jobless button: ' + p.message)
    }
    console.log('  ' + spec.steps.length + ' steps, ' + spec.connections.length + ' connections, ' + zip.envLibraries.length + ' environment and ' + zip.actionLibraries.length + ' action libraries')
  }
  console.log('\n' + files.length + ' packages: ' + failures + ' failures, ' + warnings + ' warnings')
  if (failures + warnings > 0) process.exit(1)
  console.log('accepted with zero warnings')
}
main().catch((e) => { console.error(e); process.exit(1) })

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

// Buzz is an optional add-on service that reads a PDF and drafts workflows from it.
// Designer is its only caller: the browser never talks to Buzz. This module holds the
// settings that switch Buzz on and the one function that calls it.

type Env = Record<string, string | undefined>

/** Buzz refuses to start with a shorter secret, so Designer does not try one either. */
const MIN_SECRET_LENGTH = 32
const DEFAULT_TIMEOUT_MS = 10_000
/** The upload and the package download carry a whole file. */
const DEFAULT_LONG_TIMEOUT_MS = 120_000

export interface BuzzSettings {
  url: string
  secret: string
}

/** The Buzz address and shared secret, or null when Buzz is not (fully) set up. */
export function buzzSettings(env: Env = process.env): BuzzSettings | null {
  const url = (env.BUZZ_URL ?? '').trim().replace(/\/+$/, '')
  const secret = (env.BUZZ_SHARED_SECRET ?? '').trim()
  if (!url || secret.length < MIN_SECRET_LENGTH) return null
  return { url, secret }
}

export function buzzEnabled(env: Env = process.env): boolean {
  return buzzSettings(env) !== null
}

/** A line to log at start when Buzz has an address but no usable secret, so it does not stay off in silence. Never holds the secret. */
export function buzzStartupWarning(env: Env = process.env): string | null {
  const url = (env.BUZZ_URL ?? '').trim()
  const secret = (env.BUZZ_SHARED_SECRET ?? '').trim()
  // No address: Buzz was not asked for. (The secret may be there all the same: setup-secrets always writes it.)
  if (!url) return null
  if (!secret) return 'Buzz is off: BUZZ_URL is set but BUZZ_SHARED_SECRET is not.'
  if (secret.length < MIN_SECRET_LENGTH) {
    return `Buzz is off: BUZZ_SHARED_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`
  }
  return null
}

/** Buzz did not give a usable answer: unreachable, too slow, redirected, or failing. */
export class BuzzUnavailableError extends Error {
  constructor() {
    super('buzz_unavailable')
    this.name = 'BuzzUnavailableError'
  }
}

export interface BuzzRequest {
  json?: unknown
  form?: FormData
  /** The upload and the package download: allow the long timeout. */
  long?: boolean
}

export interface BuzzClient {
  /**
   * Calls Buzz. Resolves with its answer for 2xx and 4xx; throws BuzzUnavailableError for
   * everything else (no answer in time, a redirect, a 5xx, or Buzz refusing the secret).
   */
  request(method: string, path: string, opts?: BuzzRequest): Promise<Response>
}

export function createBuzzClient(opts: {
  url: string
  secret: string
  fetch?: typeof fetch
  timeoutMs?: number
  longTimeoutMs?: number
}): BuzzClient {
  const doFetch = opts.fetch ?? fetch
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const longTimeoutMs = opts.longTimeoutMs ?? DEFAULT_LONG_TIMEOUT_MS
  return {
    async request(method, path, req = {}) {
      const headers: Record<string, string> = { 'X-Buzz-Secret': opts.secret }
      let body: BodyInit | undefined
      if (req.form) body = req.form
      else if (req.json !== undefined) {
        body = JSON.stringify(req.json)
        headers['Content-Type'] = 'application/json'
      }
      let res: Response
      try {
        res = await doFetch(`${opts.url}${path}`, {
          method,
          headers,
          body,
          // A redirect could carry the secret and the document to another address.
          redirect: 'manual',
          signal: AbortSignal.timeout(req.long ? longTimeoutMs : timeoutMs),
        })
      } catch {
        throw new BuzzUnavailableError()
      }
      // 401 means the two services do not share a secret: a set-up fault, not the author's session.
      if (res.status >= 500 || (res.status >= 300 && res.status < 400) || res.status === 401) {
        throw new BuzzUnavailableError()
      }
      // The whole answer is read here, inside the time limit: time running out part-way through it is
      // Buzz not answering, and no caller has to tell that from a fault of Designer's own.
      let bytes: ArrayBuffer
      try {
        bytes = await res.arrayBuffer()
      } catch {
        throw new BuzzUnavailableError()
      }
      return new Response(bytes.byteLength === 0 ? null : bytes, { status: res.status, headers: res.headers })
    },
  }
}

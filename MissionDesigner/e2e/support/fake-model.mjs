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

// A tiny OpenAI-compatible model server for the Buzz end-to-end test. It answers each of Buzz's
// questions, picked by the name of the JSON schema the question asks for, with what a careful
// model would say about MissionBuzz/test/fixtures/simple.pdf. The answers are the ones in
// MissionBuzz/test/simple-script.ts; keep the two alike.

import { createServer } from 'node:http'

const step = (quote, verb, summary, extra = {}) => ({
  source_quote: quote,
  verb,
  summary,
  equipment: '',
  materials: [],
  parameters: [],
  ends_when: '',
  only_if: '',
  ...extra,
})

const ANSWERS = {
  classify: (user) => ({ class: /Simple Syrup/.test(user) ? 'procedure' : 'background' }),
  steps: (user) =>
    /Put 20 kg/.test(user)
      ? {
          steps: [
            step('Put 20 kg of water in the kettle and heat it to 85°C', 'heat', 'Heat water to 85°C', {
              equipment: 'kettle',
              materials: [{ name: 'water', amount: '20 kg' }],
              parameters: [{ name: 'temperature', value: '85°C' }],
            }),
            step('Add 30 kg of sugar and agitate for at least 10 minutes', 'add', 'Add sugar', {
              materials: [{ name: 'sugar', amount: '30 kg' }],
              parameters: [{ name: 'time', value: '10 minutes' }],
            }),
          ],
        }
      : {
          steps: [
            step('Cool the syrup until the temperature drops below 40°C', 'cool', 'Cool the syrup', {
              ends_when: 'the temperature drops below 40°C',
            }),
            step(
              'Transfer the syrup to the holding tank if the lab approves the sample',
              'transfer',
              'Transfer to holding tank',
              { only_if: 'the lab approves the sample' },
            ),
          ],
        },
  structure: () => ({ parallel: [], decisions: [{ before_step: 4 }] }),
  actions: () => ({
    actions: [
      { name: 'Heat', description: 'Heat the contents.' },
      { name: 'Add Material', description: 'Add a material.' },
      { name: 'Cool', description: 'Cool the contents.' },
      { name: 'Transfer', description: 'Move the contents.' },
    ],
    assignments: [
      { step: 1, action: 'Heat' },
      { step: 2, action: 'Add Material' },
      { step: 3, action: 'Cool' },
      { step: 4, action: 'Transfer' },
    ],
  }),
  connection_test: () => ({ ok: true }),
  resource: () => ({ restricts: false, name: '', rule: 'binary exclusive use', limit: null }),
}

/** Starts the fake model on this machine only. Resolves with the server once it listens. */
export function startFakeModel(port) {
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
      res.writeHead(req.method === 'GET' ? 200 : 404).end('fake model')
      return
    }
    let raw = ''
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      try {
        const body = JSON.parse(raw)
        const answer = ANSWERS[body.response_format?.json_schema?.name]
        if (!answer) {
          res.writeHead(400).end('unknown question')
          return
        }
        const user = body.messages?.find((m) => m.role === 'user')?.content ?? ''
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: JSON.stringify(answer(user)) }, finish_reason: 'stop' }],
          }),
        )
      } catch {
        res.writeHead(400).end('bad request')
      }
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

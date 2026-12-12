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

/**
 * A History JSON download as a byte stream: `head`'s keys, then `"workflowRuns": [...]`, then
 * `"schedulePasses": [...]`, one record at a time, so a download of any size holds one record in
 * memory. Pull-driven, which gives the two behaviours a download needs:
 *
 * - The next record is read only when the client has taken the last one, and a client that goes
 *   away (cancelled download, closed tab) ends both iterators: nothing more is read from the
 *   database for a file nobody is receiving.
 * - A read that fails part-way ERRORS the stream. The server then drops the connection and the
 *   browser reports a failed download; ending normally would leave a short file that looks
 *   complete until something tries to parse it.
 */
export function historyJsonStream(
  head: Record<string, unknown>, runs: AsyncIterable<unknown>, passes: AsyncIterable<unknown>,
): ReadableStream<Uint8Array> {
  async function* chunks(): AsyncGenerator<string> {
    yield `${JSON.stringify(head).slice(0, -1)},"workflowRuns":[`;
    let first = true;
    for await (const run of runs) {
      yield `${first ? '' : ','}\n${JSON.stringify(run)}`;
      first = false;
    }
    yield '\n],"schedulePasses":[';
    first = true;
    for await (const pass of passes) {
      yield `${first ? '' : ','}\n${JSON.stringify(pass)}`;
      first = false;
    }
    yield '\n]}\n';
  }
  const source = chunks();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await source.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch (err) {
        console.error('[history] JSON export failed part-way:', err);
        controller.error(err);
      }
    },
    async cancel() {
      await source.return(undefined);
    },
  }, { highWaterMark: 1 });
}

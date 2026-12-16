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

const DONE = new Set(['COMPLETED', 'CANCELLED', 'ABORTED']);

/** Why? is offered on a step that is not finished, and on one that failed. In a run that has ended
 *  the other steps wait for nothing any more. */
export const canAskWhy = (state: string, runEnded: boolean): boolean => (runEnded ? state === 'ERRORED' : !DONE.has(state));

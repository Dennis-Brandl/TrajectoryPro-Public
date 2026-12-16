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

import { describe, expect, it } from 'vitest';
import { canAskWhy } from './why-step';

describe('canAskWhy', () => {
  it('offers it on unfinished and failed steps of a live run', () => {
    expect(['WAITING_USER', 'READY', 'ERRORED'].map((s) => canAskWhy(s, false))).toEqual([true, true, true]);
    expect(canAskWhy('COMPLETED', false)).toBe(false);
  });
  it('offers it only on failed steps once the run has ended', () => {
    expect(canAskWhy('WAITING_USER', true)).toBe(false);
    expect(canAskWhy('ERRORED', true)).toBe(true);
  });
});

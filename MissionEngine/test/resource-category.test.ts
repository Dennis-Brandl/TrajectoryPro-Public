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
//

// Spec 2026-12-06: a resource's optional Category is accepted (a string) and otherwise ignored.
import { expect, test } from 'vitest';
import { validate } from '../src/spec/validator.js';

const step = (oid: string, step_type: string) => ({
  local_id: oid, oid, step_type, version: '1.0.0', last_modified_date: '2026-01-01',
});
const specWith = (resource: Record<string, unknown>) => ({
  local_id: 'wf', oid: 'wf-cat', version: '1.0.0', last_modified_date: '2026-01-01',
  resource_property_specifications: [{ name: 'Oven', resource_type: 'binary exclusive use', ...resource }],
  steps: [step('s1', 'START'), step('e1', 'END')],
  connections: [{ from_step_id: 's1', to_step_id: 'e1' }],
});

test('a workflow resource with a category validates', () => {
  expect(validate(specWith({ category: 'Equipment (Role)' }))).toMatchObject({ valid: true });
});

// Final review: the spec drops a bad package value leniently, so a run must never fail on it.
test.each([5, null, ['x']])('a non-string category %j is ignored, not rejected', (category) => {
  expect(validate(specWith({ category }))).toMatchObject({ valid: true });
});

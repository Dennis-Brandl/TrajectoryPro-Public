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

// Copies Mission Designer's published JSON schemas into src/schemas, so that Buzz checks its packages
// against the same schemas without importing Designer code at run time.
//   node scripts/sync-schemas.mjs          copy
//   node scripts/sync-schemas.mjs --check  exit 1 if the copies differ from Designer's
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_FILES = ['managed-element.json', 'form-document.json', 'master-workflow-library.json', 'master-action-library.json', 'master-environment-library.json'];
export const DESIGNER_SCHEMAS = path.resolve(here, '..', '..', 'MissionDesigner', 'src', 'lib', 'schemas');
export const BUZZ_SCHEMAS = path.resolve(here, '..', 'src', 'schemas');

/** Line endings differ between checkouts; the JSON itself must not. */
const same = (a, b) => JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));

export function schemaDrift() {
  return SCHEMA_FILES.filter((f) => {
    const copy = path.join(BUZZ_SCHEMAS, f);
    return !fs.existsSync(copy) || !same(fs.readFileSync(copy, 'utf8'), fs.readFileSync(path.join(DESIGNER_SCHEMAS, f), 'utf8'));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const drift = schemaDrift();
    if (drift.length) { console.error(`Out of date: ${drift.join(', ')}. Run: npm run sync-schemas`); process.exit(1); }
    console.log('Schemas match Mission Designer.');
  } else {
    fs.mkdirSync(BUZZ_SCHEMAS, { recursive: true });
    for (const f of SCHEMA_FILES) fs.copyFileSync(path.join(DESIGNER_SCHEMAS, f), path.join(BUZZ_SCHEMAS, f));
    console.log(`Copied ${SCHEMA_FILES.length} schemas.`);
  }
}

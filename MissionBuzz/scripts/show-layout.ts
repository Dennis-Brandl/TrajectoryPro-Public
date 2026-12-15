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

import { readPdfLines } from '../src/extract/pdf-text.ts';
import { layoutDocument } from '../src/extract/layout.ts';
const pages = await readPdfLines(process.argv[2]);
if (process.argv[3]) for (const p of pages) for (const l of p.lines) console.log(p.page, l.y.toFixed(0), l.x.toFixed(0), l.size.toFixed(1), l.bold ? 'B' : ' ', '|', l.text);
console.log(JSON.stringify(layoutDocument('x', pages), null, 1));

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

// Builds the small PDFs the extraction tests read. Run `npm run make-fixtures` after changing it;
// the results are committed so the tests do not depend on this script.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');
fs.mkdirSync(out, { recursive: true });

async function newDoc() {
  const doc = await PDFDocument.create();
  // Fixed dates keep the files the same from one run to the next.
  doc.setCreationDate(new Date('2026-12-14T00:00:00Z'));
  doc.setModificationDate(new Date('2026-12-14T00:00:00Z'));
  return { doc, font: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
}
const save = async (doc, name) => fs.writeFileSync(path.join(out, name), await doc.save({ useObjectStreams: false }));
function lines(page, font, texts, x, top, size = 12, pitch = 14.5) {
  texts.forEach((t, i) => page.drawText(t, { x, y: 792 - top - i * pitch, size, font }));
  return top + texts.length * pitch;
}

// simple.pdf: a heading, a background paragraph, a procedure heading and two procedure paragraphs.
{
  const { doc, font, bold } = await newDoc();
  const p = doc.addPage([612, 792]);
  lines(p, bold, ['Mixing Room Notes'], 72, 72, 16);
  lines(p, font, ['The mixing room holds one kettle and one weigh scale. The kettle', 'is heated with steam and has a slow agitator.'], 72, 110);
  lines(p, bold, ['Procedure: Simple Syrup'], 72, 170, 16);
  lines(p, font, ['Put 20 kg of water in the kettle and heat it to 85°C. Add 30 kg', 'of sugar and agitate for at least 10 minutes.'], 72, 208);
  lines(p, font, ['Cool the syrup until the temperature drops below 40°C. Transfer', 'the syrup to the holding tank if the lab approves the sample.'], 72, 266);
  await save(doc, 'simple.pdf');
}

// two-column.pdf: prose in two columns with a running header on each of three pages.
{
  const { doc, font } = await newDoc();
  const left = ['Put a heel charge of RM6 in the reactor', 'and heat it to the first temperature.', 'Add the catalyst and agitate at high', 'speed for at least fifteen minutes.', 'Add the solution as fast as possible', 'while holding the temperature up.'];
  const right = ['Once the addition is complete, rinse', 'the feed piping with a charge of RM6.', 'Raise the temperature of the product', 'and hold it for fifty seven minutes.', 'Keep agitation slow enough so that', 'no vortex is visible at any time.'];
  const later = [[], ['Transfer the reactor contents to a clean tank and start agitation.', 'Rinse the reactor and all piping.'], ['Sample the product and wait for the lab.', 'Transfer the product to storage.']];
  for (let n = 1; n <= 3; n++) {
    const p = doc.addPage([612, 792]);
    lines(p, font, ['Plant Upgrade Memo'], 72, 36, 9);
    if (n === 1) { lines(p, font, left, 72, 100); lines(p, font, right, 320, 100); }
    else { lines(p, font, [later[n - 1][0]], 72, 100); lines(p, font, [later[n - 1][1]], 72, 160); }
    lines(p, font, [`Page ${n} of 3`], 280, 760, 9);
  }
  await save(doc, 'two-column.pdf');
}

// no-text.pdf: a page that is only a picture, as a scanned page is.
{
  const { doc } = await newDoc();
  const p = doc.addPage([612, 792]);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const image = await doc.embedPng(png);
  p.drawImage(image, { x: 72, y: 200, width: 468, height: 520 });
  await save(doc, 'no-text.pdf');
}

// step-table.pdf: a numbered step table with a wrapped cell, and a figure.
{
  const { doc, font, bold } = await newDoc();
  const p = doc.addPage([612, 792]);
  lines(p, bold, ['Process'], 72, 72, 12);
  lines(p, font, ['The product is made in the lab using the following procedure.'], 72, 90);
  const rows = [
    ['Step', 'Description', 'Measure', 'Range'],
    ['1', 'Pour in a layer of #778754', '1 cm high', '+/- 10 gm.'],
    ['2', 'Put on a thin layer of #778755', 'between 0.1 and 0.25 cm', ''],
    ['3', 'Make three circular incursions', '0.6 cm in diameter to a', ''],
    ['', 'of #554145', 'depth of 4 cm.', ''],
  ];
  const xs = [100, 136, 310, 470];
  let top = 130;
  for (const r of rows) {
    r.forEach((t, c) => { if (t) p.drawText(t, { x: xs[c], y: 792 - top, size: 11, font }); });
    top += r[0] === '3' ? 13.5 : 20;
  }
  p.drawRectangle({ x: 72, y: 120, width: 200, height: 120, color: rgb(0.8, 0.8, 0.8) });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  p.drawImage(await doc.embedPng(png), { x: 300, y: 120, width: 120, height: 120 });
  await save(doc, 'step-table.pdf');
}
console.log('fixtures written to', out);

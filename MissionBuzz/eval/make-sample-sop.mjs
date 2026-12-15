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

// Writes eval/items/sample-sop/sample-sop.pdf: a purpose-written two-page SOP. It is not a real procedure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const doc = await PDFDocument.create();
doc.setCreationDate(new Date('2026-01-01T00:00:00Z'));
doc.setModificationDate(new Date('2026-01-01T00:00:00Z'));
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const WIDTH = 468;
let page;
let y;
let pageNo = 0;
const newPage = () => {
  page = doc.addPage([612, 792]);
  pageNo += 1;
  page.drawText('SOP-0417  Lemon Cleaner Concentrate  Revision 3', { x: 72, y: 756, size: 9, font });
  page.drawText(`Page ${pageNo} of 2`, { x: 490, y: 36, size: 9, font });
  y = 716;
};
const heading = (text) => { y -= 10; page.drawText(text, { x: 72, y, size: 14, font: bold }); y -= 24; };
const para = (text) => {
  let line = '';
  const flush = () => { page.drawText(line, { x: 72, y, size: 11, font }); y -= 15; line = ''; };
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, 11) > WIDTH) flush();
    line = line ? `${line} ${word}` : word;
  }
  if (line) flush();
  y -= 9;
};

newPage();
heading('1. Purpose');
para('This procedure describes how one batch of Lemon Cleaner Concentrate is made in the blending area. It applies to every batch size up to 2,000 kg.');
heading('2. Scope');
para('The procedure covers the work from the first charge of water to the release of the batch to the filling department. Cleaning of the blend tank after the batch is covered by SOP-0420.');
heading('3. Equipment');
para('Blend tank BT-2 is a jacketed 2,500 litre stainless steel tank with a variable speed agitator. The additive weigh station is next to the tank and has a 50 kg floor scale. Transfer pump P-7 moves product from the blend tank to the filling line hold tank.');
heading('4. Rules');
para('Operators must wear splash goggles and nitrile gloves whenever the tank manway is open.');
para('Only one batch at a time may use the filling line.');
para('Record every weight on the batch record before the next step is started.');
heading('5. Procedure');
para('Charge 1,200 kg of softened water to the blend tank and start the agitator at 40 RPM. Heat the water to 55°C. While the water is heating, weigh 35 kg of citric acid and 12 kg of lemon fragrance at the additive weigh station.');
newPage();
para('When the water has reached 55°C, add the citric acid through the manway and agitate for at least 10 minutes. Add 600 kg of surfactant blend SB-4 at no more than 30 kg per minute, and keep the temperature between 50°C and 60°C during the addition.');
para('Cool the batch until the temperature is below 30°C. Add the lemon fragrance and agitate for 5 minutes at 60 RPM. Take a 250 ml sample and send it to the quality laboratory.');
para('Transfer the batch to the filling line hold tank with pump P-7 only after the quality laboratory has approved the sample.');
heading('6. Records');
para('The completed batch record is signed by the operator and the shift supervisor and is filed with the quality laboratory report.');

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'items', 'sample-sop', 'sample-sop.pdf');
fs.writeFileSync(out, await doc.save());
console.log(out);

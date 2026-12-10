// Generates sample PDFs used by the eval harness and manual testing.
// Run from server/: `node scripts/make-fixtures.cjs`
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const outDir = path.resolve(__dirname, '../../eval/fixtures');
fs.mkdirSync(outDir, { recursive: true });

function makePdf(file, build) {
  const doc = new PDFDocument({ margin: 54 });
  const stream = fs.createWriteStream(path.join(outDir, file));
  doc.pipe(stream);
  build(doc);
  doc.end();
  return new Promise((res) => stream.on('finish', res));
}

async function main() {
  // msa_v1: termination 30 days + an isolation sentinel.
  await makePdf('msa_v1.pdf', (doc) => {
    doc.fontSize(16).text('Master Services Agreement', { underline: true });
    doc.moveDown().fontSize(11);
    doc.text('1. Term. This Agreement commences on the Effective Date and continues for one (1) year.');
    doc.moveDown();
    doc.text('2. Termination. Either party may terminate this Agreement by providing a termination notice of 30 days in writing.');
    doc.moveDown();
    doc.text('3. Confidential marker: ZEBRA-CLAUSE-7731 governs the handling of restricted materials.');
    doc.addPage().fontSize(11);
    doc.text('4. Governing Law. This Agreement is governed by the laws of the State of Delaware.');
  });

  // msa_v2: SAME logical name, termination 60 days (supersede test).
  await makePdf('msa_v2.pdf', (doc) => {
    doc.fontSize(16).text('Master Services Agreement', { underline: true });
    doc.moveDown().fontSize(11);
    doc.text('1. Term. This Agreement commences on the Effective Date and continues for two (2) years.');
    doc.moveDown();
    doc.text('2. Termination. Either party may terminate this Agreement by providing a termination notice of 60 days in writing.');
    doc.addPage().fontSize(11);
    doc.text('4. Governing Law. This Agreement is governed by the laws of the State of New York.');
  });

  // policy_tables: a fee table for table-lookup tests.
  await makePdf('policy_tables.pdf', (doc) => {
    doc.fontSize(16).text('Pricing & Overage Policy');
    doc.moveDown().fontSize(11).text('Section 5. The late payment penalty is 1.5% per month on overdue balances.');
    doc.addPage().fontSize(13).text('Overage Rate Table', { underline: true });
    doc.moveDown().fontSize(11);
    const rows = [
      ['Tier', 'Included Units', 'Overage Rate'],
      ['Tier 1', '10,000', '$0.20 per unit'],
      ['Tier 2', '50,000', '$0.12 per unit'],
      ['Tier 3', '250,000', '$0.08 per unit'],
      ['Tier 4', '1,000,000', '$0.05 per unit'],
    ];
    rows.forEach((r) => doc.text(r.join('    |    ')));
  });

  console.log('Fixtures written to', outDir);
}

main();

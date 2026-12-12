const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { PDFDocument } = require('pdf-lib');
const { inspectPdf, extractPage } = require('../src/infrastructure/pdf/documents.cjs');

async function createPdf(width) {
  const doc = await PDFDocument.create();
  doc.setTitle('Microsoft Word - Draft');
  doc.addPage([200, 300]);
  doc.addPage([width, 500]);
  return Buffer.from(await doc.save());
}

test('讀取頁數並略過文書軟體自動產生的標題', async () => {
  assert.deepEqual(await inspectPdf(await createPdf(400)), { pages: 2, info: null });
});

test('依頁碼擷取單頁，原檔替換後相同修改時間也能讀到新頁面', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'javis-pdf-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'original.pdf');
  const temporary = join(root, 'replacement.pdf');
  const timestamp = new Date('2026-01-01T00:00:00Z');
  for (const width of [400, 600]) {
    fs.writeFileSync(temporary, await createPdf(width));
    fs.utimesSync(temporary, timestamp, timestamp);
    fs.renameSync(temporary, file);
    const result = await PDFDocument.load(await extractPage(file, 2));
    assert.equal(result.getPageCount(), 1);
    assert.deepEqual(result.getPage(0).getSize(), { width, height: 500 });
  }
  await assert.rejects(extractPage(file, 0), RangeError);
  await assert.rejects(extractPage(file, 3), RangeError);
});

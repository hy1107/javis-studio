'use strict';

const fs = require('node:fs');
const MAX_PDF = 150 * 1024 * 1024;
const loadOptions = { ignoreEncryption: true, updateMetadata: false };
const genericTitle = /^(microsoft word|untitled|arxiv|paper|main|manuscript|\S+\.(pdf|docx?|tex|dvi))/i;

/** @param {Buffer} bytes */
async function inspectPdf(bytes) {
  if (!bytes || bytes.length < 8 || bytes.toString('latin1', 0, 5) !== '%PDF-') {
    throw new Error('這不是 PDF 檔');
  }
  if (bytes.length > MAX_PDF) throw new Error('PDF 太大（超過 150 MB）');

  const { PDFDocument } = require('pdf-lib');
  try {
    const doc = await PDFDocument.load(bytes, loadOptions);
    const title = (doc.getTitle() || '').trim();
    const author = (doc.getAuthor() || '').trim();
    const info = title.length >= 8 && !genericTitle.test(title)
      ? { title, authors: author.replace(/\s*(,|\band\b)\s*/g, '; ') }
      : null;
    return { pages: doc.getPageCount(), info };
  } catch (error) {
    throw new Error('讀不出這個 PDF：' + (error instanceof Error ? error.message : String(error)));
  }
}

/** @type {Map<string, { stat: import('node:fs').Stats, doc: import('pdf-lib').PDFDocument }>} */
const cache = new Map();

/** @param {string} file */
async function loadOriginal(file) {
  const stat = fs.statSync(file);
  const cached = cache.get(file);
  if (cached && cached.stat.ino === stat.ino && cached.stat.mtimeMs === stat.mtimeMs &&
      cached.stat.size === stat.size && cached.stat.ctimeMs === stat.ctimeMs) {
    return cached.doc;
  }

  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(file), loadOptions);
  cache.set(file, { stat, doc });
  if (cache.size > 3) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return doc;
}

/**
 * @param {string} file
 * @param {number} pageNumber 從 1 開始的 PDF 頁碼
 */
async function extractPage(file, pageNumber) {
  const { PDFDocument } = require('pdf-lib');
  const original = await loadOriginal(file);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > original.getPageCount()) {
    throw new RangeError('沒有這一頁');
  }
  const output = await PDFDocument.create();
  const [page] = await output.copyPages(original, [pageNumber - 1]);
  output.addPage(page);
  return Buffer.from(await output.save());
}

module.exports = { MAX_PDF, inspectPdf, extractPage };

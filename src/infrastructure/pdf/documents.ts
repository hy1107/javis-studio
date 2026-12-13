import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';

export const MAX_PDF = 150 * 1024 * 1024;
const loadOptions = { ignoreEncryption: true, updateMetadata: false };
const genericTitle = /^(microsoft word|untitled|arxiv|paper|main|manuscript|\S+\.(pdf|docx?|tex|dvi))/i;

export async function inspectPdf(bytes: Buffer) {
  if (!bytes || bytes.length < 8 || bytes.toString('latin1', 0, 5) !== '%PDF-') {
    throw new Error('這不是 PDF 檔');
  }
  if (bytes.length > MAX_PDF) throw new Error('PDF 太大（超過 150 MB）');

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

const cache = new Map<string, { stat: fs.Stats; doc: PDFDocument }>();

async function loadOriginal(file: string): Promise<PDFDocument> {
  const stat = fs.statSync(file);
  const cached = cache.get(file);
  if (
    cached &&
    cached.stat.ino === stat.ino &&
    cached.stat.mtimeMs === stat.mtimeMs &&
    cached.stat.size === stat.size &&
    cached.stat.ctimeMs === stat.ctimeMs
  ) {
    return cached.doc;
  }

  const doc = await PDFDocument.load(fs.readFileSync(file), loadOptions);
  cache.set(file, { stat, doc });
  if (cache.size > 3) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return doc;
}

/**
 * @param file
 * @param pageNumber 從 1 開始的 PDF 頁碼
 */
export async function extractPage(file: string, pageNumber: number): Promise<Buffer> {
  const original = await loadOriginal(file);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > original.getPageCount()) {
    throw new RangeError('沒有這一頁');
  }
  const output = await PDFDocument.create();
  const [page] = await output.copyPages(original, [pageNumber - 1]);
  output.addPage(page);
  return Buffer.from(await output.save());
}

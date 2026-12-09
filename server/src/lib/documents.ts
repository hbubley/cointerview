// Turn an uploaded document (your resume, or prep documents a company sends you) into plain text, once,
// so it can be reused as context without re-sending the file.
//   .txt / .md  read directly
//   .docx       unzipped here (Node built-ins only) and the paragraphs pulled out of word/document.xml
//   .pdf        unpdf (Mozilla's PDF.js, serverless build), so it works on any OS and uses no Claude tokens
// The text is stored and reused; the file itself isn't kept.

import { inflateRawSync } from 'node:zlib';
import { extractText, getDocumentProxy } from 'unpdf';
import { decodeEntities } from './jobs.js';

const MAX_BYTES = 8 * 1024 * 1024;

export async function documentToText({ fileName = '', dataBase64 }: { fileName?: string; dataBase64?: string }): Promise<string> {
  const buf = Buffer.from(String(dataBase64 || ''), 'base64');
  if (!buf.length) throw Object.assign(new Error('The file is empty.'), { statusCode: 400 });
  if (buf.length > MAX_BYTES) throw Object.assign(new Error('That file is over 8 MB.'), { statusCode: 413 });

  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf' || buf.subarray(0, 5).toString() === '%PDF-') return pdfToText(buf);
  if (ext === 'docx') return docxToText(buf);
  if (['txt', 'md', 'markdown', 'text', 'rtf'].includes(ext)) return buf.toString('utf8');
  throw Object.assign(new Error('Upload a PDF, Word (.docx) or text file, or paste the text instead.'), { statusCode: 400 });
}

/** Resumes and prep packets are short; refuse anything that would take long to read. */
const MAX_PDF_PAGES = 50;

async function pdfToText(buf: Buffer): Promise<string> {
  const cantRead = (why: string) =>
    Object.assign(new Error(`${why} Upload it as a Word (.docx) or text file, or paste the text instead.`), { statusCode: 400 });

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    // PDF.js takes ownership of the bytes, so hand it a copy. Cap image decoding (~16 MP) so a hostile file
    // can't make it allocate gigabytes; we only need the text.
    pdf = await getDocumentProxy(new Uint8Array(buf), { maxImageSize: 16_777_216 });
    if (pdf.numPages > MAX_PDF_PAGES) throw cantRead(`This PDF has ${pdf.numPages} pages; the limit is ${MAX_PDF_PAGES}.`);
    const { text } = await extractText(pdf, { mergePages: true });
    const clean = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (clean.length < 40) throw cantRead('This PDF has no readable text (it may be a scanned image).');
    return clean;
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode) throw err;
    throw cantRead("Couldn't read this PDF.");
  } finally {
    await pdf?.loadingTask.destroy().catch(() => {}); // frees the document and its worker
  }
}

/** Minimal ZIP reader: find word/document.xml via the central directory and inflate it. */
function docxToText(buf: Buffer): string {
  const fail = (): never => {
    throw Object.assign(new Error("That doesn't look like a Word .docx file. Try saving it as PDF, or paste the text."), { statusCode: 400 });
  };
  // End of central directory record: last 22+ bytes, signature 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail();
  const entries = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) fail();
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name !== 'word/document.xml') continue;

    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    const xml = (method === 8 ? inflateRawSync(raw) : raw).toString('utf8');
    return decodeEntities(
      xml
        .replace(/<w:tab\/>/g, '\t')
        .replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<\/w:p>/g, '\n')
        .replace(/<[^>]+>/g, ''),
    )
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return fail();
}

/** Kept for the resume upload route. */
export const resumeToText = documentToText;

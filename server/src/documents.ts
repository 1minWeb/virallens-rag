import { Router, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { AuthedRequest } from './auth';
import { ai } from './ai';
import { extractPages, chunkPages } from './chunking';
import { documentRepo, chunkRepo, ChunkInput } from './repos';

const MAX_BYTES = 100 * 1024 * 1024; // 100MB upload cap (M-01). DoS/cost guard still applies.
const MAX_PAGES = 1000; // M-01

// Original PDFs live on disk, keyed by document UUID (never the user's filename — SEC-24),
// so the in-app PDF.js viewer can render the real file (M-02).
fs.mkdirSync(config.filesDir, { recursive: true });
const filePath = (docId: string) => path.join(config.filesDir, `${docId}.pdf`);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Only PDF files are supported.'));
  },
});

export const documentsRouter = Router();

function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

// Minimal magic-byte check: a real PDF starts with "%PDF-" (SEC-20). Cheap defence
// against a mislabelled upload slipping past the mimetype filter.
function looksLikePdf(buf: Buffer): boolean {
  return buf.length > 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

documentsRouter.get('/', (req: AuthedRequest, res: Response) => {
  res.json({ documents: documentRepo.listForUser(req.userId!) });
});

documentsRouter.post(
  '/',
  upload.single('file'),
  async (req: AuthedRequest, res: Response) => {
    const userId = req.userId!;
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded.' });
    if (!looksLikePdf(file.buffer)) {
      return res.status(422).json({ error: "This file isn't a valid PDF (failed signature check)." });
    }

    const name = (file.originalname || 'document.pdf').replace(/\.pdf$/i, '');

    let pages: string[];
    try {
      pages = await extractPages(file.buffer);
    } catch {
      return res.status(422).json({ error: "Couldn't read this PDF. It may be corrupted or encrypted — upload an unlocked copy." });
    }
    if (pages.length === 0 || pages.every((p) => p.trim().length < 20)) {
      return res
        .status(422)
        .json({ error: "This looks like a scanned PDF — no selectable text found. OCR isn't enabled in this build (see ADR-0003)." });
    }
    if (pages.length > MAX_PAGES) {
      return res.status(413).json({ error: `Document too long (${pages.length} pages; max ${MAX_PAGES}).` });
    }

    const chunks = chunkPages(pages);
    if (chunks.length === 0) return res.status(422).json({ error: 'No extractable content.' });

    // Create the document in 'ingesting' state — not retrievable until committed.
    const version = documentRepo.nextVersion(userId, name);
    const doc = documentRepo.createIngesting(userId, name, version, file.size);

    try {
      // Embed with a small header prefix per chunk (improves retrieval of ambiguous
      // rows/snippets); store the RAW text so citations read cleanly.
      const inputs = chunks.map((c) => `[Document: ${name} | Page ${c.page}]\n${c.text}`);
      const embeddings = await ai.embed(inputs);

      const chunkInputs: ChunkInput[] = chunks.map((c, i) => ({
        page: c.page,
        chunkIndex: c.chunkIndex,
        text: c.text,
        embedding: normalize(embeddings[i]),
        tokens: c.tokens,
      }));

      // Persist the original bytes BEFORE the version-flip commit. If this write fails,
      // the previous active version is untouched (commitIngestion hasn't run), so a
      // document is never left with zero active versions.
      fs.writeFileSync(filePath(doc.id), file.buffer);
      // Atomic: insert chunks + FTS, supersede old active version, flip to active.
      // If this throws, the transaction rolls back (old version stays active).
      chunkRepo.commitIngestion(userId, doc.id, name, pages.length, chunkInputs);
    } catch (err) {
      // Ingestion failed → remove the half-built 'ingesting' doc AND its bytes so the
      // previous active version keeps serving and nothing partial is left behind.
      documentRepo.delete(userId, doc.id);
      fs.rmSync(filePath(doc.id), { force: true });
      return res.status(502).json({ error: 'Failed to index the document.' });
    }

    res.status(201).json({ document: documentRepo.getForUser(userId, doc.id) });
  },
);

// Return the original PDF for the in-app viewer, base64-encoded inside a JSON body.
// Tenant-scoped: a user can only fetch a file whose document row belongs to them
// (IDOR → 404, consistent with delete).
//
// Why base64-in-JSON instead of streaming application/pdf: PDF.js renders from an
// ArrayBuffer we pass as `data`, so it never needs a document response. Delivering the
// bytes as JSON means no browser/host context treats the response as a downloadable
// file (some sandboxed/automated contexts intercept document downloads). The ~33% size
// overhead is immaterial at take-home scale; a streamed binary endpoint is the
// production optimisation if large files dominate.
documentsRouter.get('/:id/content', (req: AuthedRequest, res: Response) => {
  const doc = documentRepo.getForUser(req.userId!, req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const p = filePath(doc.id);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'File not available.' });
  const buf = fs.readFileSync(p);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.json({ name: doc.name, base64: buf.toString('base64') });
});

documentsRouter.delete('/:id', (req: AuthedRequest, res: Response) => {
  const ok = documentRepo.delete(req.userId!, req.params.id);
  // 404 (not 403) on a miss so document ids can't be probed for existence.
  if (!ok) return res.status(404).json({ error: 'Document not found.' });
  // Remove the original bytes too (hard delete leaves nothing retrievable — M-08).
  fs.rmSync(filePath(req.params.id), { force: true });
  res.json({ ok: true });
});

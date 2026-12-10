import { Router, Response } from 'express';
import multer from 'multer';
import { AuthedRequest } from './auth';
import { ai } from './ai';
import { extractPages, chunkPages } from './chunking';
import { documentRepo, chunkRepo, ChunkInput } from './repos';

const MAX_BYTES = 25 * 1024 * 1024; // 25MB upload cap (DoS / cost guard)
const MAX_PAGES = 400;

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

    const name = (file.originalname || 'document.pdf').replace(/\.pdf$/i, '');

    let pages: string[];
    try {
      pages = await extractPages(file.buffer);
    } catch {
      return res.status(422).json({ error: "Couldn't read this PDF. It may be corrupted or image-only." });
    }
    if (pages.length === 0 || pages.every((p) => p.trim().length < 20)) {
      return res
        .status(422)
        .json({ error: "This looks like a scanned PDF — no selectable text found. OCR isn't supported yet." });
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

      // Atomic: insert chunks + FTS, supersede old active version, flip to active.
      chunkRepo.commitIngestion(userId, doc.id, name, pages.length, chunkInputs);
    } catch (err) {
      // Ingestion failed → remove the half-built 'ingesting' doc so the previous
      // active version keeps serving and nothing partial is left behind.
      documentRepo.delete(userId, doc.id);
      return res.status(502).json({ error: 'Failed to index the document (embedding provider error).' });
    }

    res.status(201).json({ document: documentRepo.getForUser(userId, doc.id) });
  },
);

documentsRouter.delete('/:id', (req: AuthedRequest, res: Response) => {
  const ok = documentRepo.delete(req.userId!, req.params.id);
  // 404 (not 403) on a miss so document ids can't be probed for existence.
  if (!ok) return res.status(404).json({ error: 'Document not found.' });
  res.json({ ok: true });
});

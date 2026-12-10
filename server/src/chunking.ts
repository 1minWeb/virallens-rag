// PDF text extraction + page-aware chunking.
//
// Design (synthesised from the RAG review):
//  - Extract text PAGE BY PAGE; page number is a first-class citation unit.
//  - A chunk NEVER crosses a page boundary, so every chunk maps to exactly one
//    page → citations resolve to a single page deterministically.
//  - Target ~500 tokens, hard max 800, ~80-token overlap, drop sub-50-token tails.
//  - Table-ish lines are kept together (we split on blank lines / paragraphs, not
//    mid-line), and we reconstruct rough line layout from text positions.
//
// Tokens are approximated as ceil(chars / 4) to avoid a tiktoken dependency; this
// is accurate enough for sizing and keeps the dependency tree small (a documented
// trade-off).

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse = require('pdf-parse');

const TARGET_TOKENS = 500;
const MAX_TOKENS = 800;
const OVERLAP_TOKENS = 80;
const MIN_TOKENS = 50;

export interface ParsedChunk {
  page: number;
  chunkIndex: number;
  text: string;
  tokens: number;
}

const approxTokens = (s: string): number => Math.ceil(s.length / 4);

/** Reconstruct a page's text from pdf.js text items, preserving line structure. */
async function renderPage(pageData: any): Promise<string> {
  const content = await pageData.getTextContent();
  type Item = { str: string; x: number; y: number };
  const items: Item[] = content.items.map((it: any) => ({
    str: it.str,
    x: it.transform[4],
    y: it.transform[5],
  }));
  // Group into lines by y (rounded), then order lines top→bottom, items left→right.
  const lines = new Map<number, Item[]>();
  for (const it of items) {
    const key = Math.round(it.y);
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key)!.push(it);
  }
  const ordered = [...lines.entries()]
    .sort((a, b) => b[0] - a[0]) // PDF y grows upward
    .map(([, lineItems]) =>
      lineItems
        .sort((a, b) => a.x - b.x)
        .map((i) => i.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((l) => l.length > 0);
  return ordered.join('\n');
}

async function parseOnce(buffer: Buffer): Promise<string[]> {
  const pages: string[] = [];
  await pdfParse(buffer, {
    pagerender: async (pageData: any) => {
      const text = await renderPage(pageData);
      pages.push(text);
      return text;
    },
  });
  return pages;
}

/**
 * Extract text per page. Returns one string per page (1-indexed by array order).
 *
 * pdf-parse (and the pdf.js it bundles) can throw on its FIRST invocation in a fresh
 * process due to lazy worker initialisation; it is reliable thereafter. We retry with
 * a short back-off so a cold start never costs a real upload. This also partially
 * satisfies AI-09 (ingestion retries with back-off); the full async queue + DLQ is an
 * ADR-tracked future item.
 */
export async function extractPages(buffer: Buffer): Promise<string[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await parseOnce(buffer);
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
  throw lastErr;
}

/** Warm pdf.js on boot so the first real upload isn't the one that eats the cold start. */
export async function warmupExtractor(): Promise<void> {
  // A minimal valid one-page PDF (no text) — enough to force worker init.
  const tiny =
    '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n' +
    'trailer<</Root 1 0 R>>\n%%EOF';
  try {
    await extractPages(Buffer.from(tiny, 'latin1'));
  } catch {
    /* best-effort warm-up; the per-upload retry is the real safety net */
  }
}

/** Split one page's text into overlapping, size-bounded chunks. */
function chunkPage(pageText: string, page: number, startIndex: number): ParsedChunk[] {
  const paras = pageText
    .split(/\n{2,}|\n(?=\s*[-*•]|\s*\d+[.)])/) // blank lines or list-item starts
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: ParsedChunk[] = [];
  let buf = '';
  let idx = startIndex;

  const push = () => {
    const text = buf.trim();
    if (!text) return;
    chunks.push({ page, chunkIndex: idx++, text, tokens: approxTokens(text) });
    // carry overlap: keep the trailing ~OVERLAP_TOKENS characters as context
    const overlapChars = OVERLAP_TOKENS * 4;
    buf = text.length > overlapChars ? text.slice(text.length - overlapChars) : text;
  };

  for (const para of paras) {
    const candidate = buf ? `${buf}\n\n${para}` : para;
    if (approxTokens(candidate) > TARGET_TOKENS && buf) {
      push();
      buf = buf ? `${buf}\n\n${para}` : para;
    } else {
      buf = candidate;
    }
    // Hard ceiling: a single huge paragraph/table gets force-split.
    while (approxTokens(buf) > MAX_TOKENS) {
      const cut = MAX_TOKENS * 4;
      const head = buf.slice(0, cut);
      chunks.push({ page, chunkIndex: idx++, text: head.trim(), tokens: approxTokens(head) });
      buf = buf.slice(cut - OVERLAP_TOKENS * 4);
    }
  }
  // flush remainder (merge into previous if it's a tiny tail)
  const tail = buf.trim();
  if (tail) {
    if (approxTokens(tail) < MIN_TOKENS && chunks.length > 0) {
      const last = chunks[chunks.length - 1];
      last.text = `${last.text}\n\n${tail}`.trim();
      last.tokens = approxTokens(last.text);
    } else {
      chunks.push({ page, chunkIndex: idx++, text: tail, tokens: approxTokens(tail) });
    }
  }
  return chunks;
}

/** Full pipeline: pages → page-bounded chunks with continuous chunkIndex. */
export function chunkPages(pages: string[]): ParsedChunk[] {
  const all: ParsedChunk[] = [];
  let idx = 0;
  pages.forEach((text, i) => {
    const pageChunks = chunkPage(text, i + 1, idx);
    idx += pageChunks.length;
    all.push(...pageChunks);
  });
  return all;
}

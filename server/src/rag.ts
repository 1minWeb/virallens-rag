import { ai } from './ai';
import { chunkRepo, documentRepo, RetrievedChunk } from './repos';

// Retrieval + grounding parameters (from the RAG review; tunable).
const VECTOR_POOL = 20;
const KEYWORD_POOL = 20;
const FINAL_K = 6;
// cosine below this for the TOP chunk => nothing relevant => refuse.
// The mock provider's bag-of-words cosine lives on a lower scale than OpenAI's
// dense embeddings, so it gets a lower floor (it's a dev/CI path, not answer-grade).
// Tunable per provider via env for precision/recall sweeps.
// Key off the EMBEDDING space, not the answer model: the Anthropic provider uses the mock
// bag-of-words embedder (dim 512) unless an OpenAI key is present, and that lower-scale
// cosine needs the lower floor regardless of which model writes the answer.
const USES_MOCK_EMBEDDINGS = ai.embeddingDim === 512;
const ABS_FLOOR = USES_MOCK_EMBEDDINGS
  ? parseFloat(process.env.MOCK_ABS_FLOOR ?? '0.12')
  : parseFloat(process.env.ABS_FLOOR ?? '0.3');
const REL_FLOOR = 0.5; // drop chunks scoring < 0.5 * top cosine
const RRF_K = 60;

const REFUSAL = "I couldn't find this in your documents.";

export interface Citation {
  ref: number;
  documentId: string;
  documentName: string;
  page: number;
  quote: string;
}
export interface Answer {
  answered: boolean;
  answer: string;
  citations: Citation[];
}

function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

const STOP = new Set(
  ('the a an of to in on for and or is are was were be been what which who whom how do does did ' +
    'this that these those my your our their it its as at by with from about into over than then ' +
    'can could should would will shall may might must not no yes i you we they he she them us me ' +
    'best better good vs versus compare comparison summarize summary tell give show list please').split(/\s+/),
);

function contentWords(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9][a-z0-9+#.]{2,}/g) ?? []).filter((w) => !STOP.has(w));
}

/**
 * Rewrite a follow-up into a standalone retrieval query (AI-20). A short/low-content
 * question like "which is best" carries almost no retrievable signal on its own, so we
 * fold in the content words of the most recent prior turn — crucially the previous
 * ANSWER, which names the entities under discussion — before retrieval. The LLM still
 * answers the ORIGINAL question; only the retrieval query is augmented.
 */
export function buildRetrievalQuery(question: string, history: ConversationTurn[]): string {
  const cw = contentWords(question);
  if (cw.length >= 4 || history.length === 0) return question;
  const recent = [...history].reverse();
  const prevUser = recent.find((m) => m.role === 'user');
  const prevAnswer = recent.find((m) => m.role === 'assistant');
  const extra = contentWords(`${prevAnswer?.content ?? ''} ${prevUser?.content ?? ''}`)
    .slice(0, 40)
    .join(' ');
  return extra ? `${question} ${extra}` : question;
}

// A broad "summarize / what is this document about" request carries almost no retrievable
// signal — under dense embeddings it sits far from any specific passage and would be
// wrongly refused by the similarity floor. These are legitimately whole-document requests,
// so we retrieve representative chunks and skip the ABS floor (we still refuse when there
// are genuinely no sources, i.e. the user has no documents).
const SUMMARY_RE =
  /\b(summar(y|ise|ize|ies)|overview|tl;?dr|key (points|takeaways|ideas)|main (points|ideas|takeaways)|gist|high[-\s]?level|what('?s| is| are) (this|the|these) (document|doc|file|pdf|report|contract)s?\b.*\babout)\b/i;

export function isBroadSummaryQuery(q: string): boolean {
  return SUMMARY_RE.test(q);
}

/** Hybrid retrieve: vector + keyword, Reciprocal-Rank-Fusion, floor gate. */
async function retrieve(
  userId: string,
  retrievalQuery: string,
  broad = false,
): Promise<{ chunks: RetrievedChunk[]; relevant: boolean }> {
  const [qEmbRaw] = await ai.embed([retrievalQuery]);
  const qEmb = normalize(qEmbRaw);

  const vector = chunkRepo.searchVector(userId, qEmb, VECTOR_POOL);
  const keyword = chunkRepo.searchKeyword(userId, retrievalQuery, KEYWORD_POOL);

  const cosineById = new Map(vector.map((c) => [c.id, c.score]));
  const topCosine = vector.length ? vector[0].score : 0;
  // Floor gate — skipped for broad summary requests (the whole document is in scope), but
  // only when sources actually exist; with no documents there is nothing to summarize.
  if (!broad && topCosine < ABS_FLOOR) return { chunks: [], relevant: false };
  if (broad && vector.length === 0 && keyword.length === 0) return { chunks: [], relevant: false };

  // RRF fusion for ordering.
  const fused = new Map<string, { chunk: RetrievedChunk; score: number }>();
  const add = (list: RetrievedChunk[]) =>
    list.forEach((c, i) => {
      const prev = fused.get(c.id);
      const inc = 1 / (RRF_K + i + 1);
      if (prev) prev.score += inc;
      else fused.set(c.id, { chunk: c, score: inc });
    });
  add(vector);
  add(keyword);

  const ranked = [...fused.values()].sort((a, b) => b.score - a.score).map((x) => x.chunk);
  // Relative floor using cosine where we have it (keeps citations trustworthy).
  const kept = ranked
    .filter((c) => (cosineById.get(c.id) ?? topCosine) >= REL_FLOOR * topCosine)
    .slice(0, FINAL_K);

  return { chunks: kept, relevant: kept.length > 0 };
}

const SYSTEM_PROMPT = `You are a document-grounded assistant. You answer ONLY using the SOURCES provided below. Each source is labeled [n] with its document title and page number.

HARD RULES:
1. Use ONLY information found in the SOURCES. Do not use outside knowledge, do not infer, do not guess, do not fill gaps.
2. Every factual sentence in your answer MUST end with one or more citations in the form [n] that point to the source(s) that directly support it.
3. If the SOURCES do not contain enough information to answer, you MUST set "answered" to false and use exactly this answer: "${REFUSAL}". A wrong or unsupported answer is worse than admitting you don't know.
4. Do not combine facts across sources in a way the sources do not state.
5. When reading tables, respect the row/column headers; do not misattribute a value to the wrong row or column.
6. Quote numbers, dates, dollar amounts, and defined terms exactly as written.

OUTPUT FORMAT — return STRICT JSON only, no prose outside it:
{
  "answer": "<grounded answer with inline [n] citations, or the refusal sentence>",
  "citations": [ { "ref": 1, "quote": "<=200 char verbatim snippet from source [1] that supports a claim>" } ],
  "answered": true
}`;

function buildUserPrompt(chunks: RetrievedChunk[], names: Map<string, string>, question: string): string {
  const sources = chunks
    .map((c, i) => `[${i + 1}] (${names.get(c.document_id) ?? 'Document'}, p.${c.page})\n${c.text}`)
    .join('\n\n');
  return `CONTEXT:\n${sources}\n\nQUESTION: ${question}`;
}

function normText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Main entry: returns a validated, grounded answer (or a refusal). */
export async function answerQuestion(
  userId: string,
  question: string,
  history: ConversationTurn[] = [],
): Promise<Answer> {
  // Follow-up rewriting (AI-20): a short question retrieves on the conversation context.
  const retrievalQuery = buildRetrievalQuery(question, history);
  // Broad "summarize this document" requests are whole-document — bypass the similarity
  // floor so a generic query isn't wrongly refused (still refuses with no documents).
  const { chunks, relevant } = await retrieve(userId, retrievalQuery, isBroadSummaryQuery(question));
  if (!relevant) return { answered: false, answer: REFUSAL, citations: [] };

  const docs = documentRepo.listForUser(userId);
  const names = new Map(docs.map((d) => [d.id, d.name]));

  const raw = await ai.answer(SYSTEM_PROMPT, buildUserPrompt(chunks, names, question), () => {});

  // Parse model JSON; tolerate code fences / stray text.
  let parsed: { answer?: string; answered?: boolean; citations?: { ref: number; quote: string }[] };
  try {
    const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
    parsed = JSON.parse(json);
  } catch {
    // Non-JSON provider (e.g. mock extractive) → treat text as answer, cite [1].
    parsed = { answer: raw.trim(), answered: true, citations: [{ ref: 1, quote: '' }] };
  }

  if (parsed.answered === false || !parsed.answer || parsed.answer.trim() === REFUSAL) {
    return { answered: false, answer: REFUSAL, citations: [] };
  }

  // ---- Self-check Layer A (deterministic) ----
  const rawCites = parsed.citations ?? [];
  // A1: an "answered" response with no citations is not trustworthy → refuse.
  if (rawCites.length === 0) return { answered: false, answer: REFUSAL, citations: [] };

  const citations: Citation[] = [];
  for (const rc of rawCites) {
    const idx = rc.ref - 1;
    // A2: ref must point to a real source we provided.
    if (idx < 0 || idx >= chunks.length) continue;
    const chunk = chunks[idx];
    // A3: the quoted snippet should actually appear in the cited chunk (loose match
    // allows minor whitespace/truncation differences). Empty quote (mock) is allowed.
    if (rc.quote && !normText(chunk.text).includes(normText(rc.quote).slice(0, 120))) continue;
    // Citation metadata is derived from OUR data, never the model's claims.
    citations.push({
      ref: citations.length + 1,
      documentId: chunk.document_id,
      documentName: names.get(chunk.document_id) ?? 'Document',
      page: chunk.page,
      quote: rc.quote || chunk.text.slice(0, 200),
    });
  }

  // If every citation failed validation, the answer isn't grounded → refuse.
  if (citations.length === 0) return { answered: false, answer: REFUSAL, citations: [] };

  return { answered: true, answer: parsed.answer.trim(), citations };
}

export { REFUSAL };

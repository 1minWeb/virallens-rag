import { config } from './config';

/**
 * One interface the rest of the app talks to. Embeddings come from a FIXED backend
 * (chosen at startup) because vectors from different models can't be compared and the
 * DB stores them; the ANSWER model is switchable at runtime (answers never touch stored
 * vectors), so a user can flip between Ollama / Gemini / OpenAI / Claude / mock live.
 */
export interface AIProvider {
  readonly embeddingDim: number;
  // `kind` lets embedders that want asymmetric query/document encoding (e.g. nomic's
  // search_query:/search_document: prefixes) do the right thing. Defaults to 'document'.
  embed(texts: string[], kind?: 'query' | 'document'): Promise<number[][]>;
  answer(system: string, user: string, onToken: (t: string) => void): Promise<string>;
}

// ---------------------------------------------------------------------------
// Shared low-level callers (raw fetch — no SDK dependency, keeps the tree small).
// ---------------------------------------------------------------------------

/** OpenAI-compatible streaming chat. Works for OpenAI, Ollama, and Gemini's OpenAI endpoint. */
async function openaiCompatAnswer(
  baseUrl: string,
  key: string,
  model: string,
  system: string,
  user: string,
  onToken: (t: string) => void,
): Promise<string> {
  const payload = JSON.stringify({
    model,
    temperature: 0, // deterministic, grounded — no creative drift
    stream: true,
    // Enforce valid JSON at the source (the system prompt asks for strict JSON). Stops
    // smaller models emitting almost-valid JSON the parser can't trust. Harmlessly ignored
    // by endpoints that don't support it.
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  // Overall deadline so a stuck/slow provider can't hold the connection forever.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    // Retry transient overloads (503/429) — common on free hosted tiers (e.g. Gemini).
    let res!: Response;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: payload,
        signal: ctrl.signal,
      });
      if (res.ok || (res.status !== 503 && res.status !== 429)) break;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
    if (!res.ok || !res.body) throw new Error(`chat failed: ${res.status} ${await res.text()}`);
    let full = '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const token = JSON.parse(data)?.choices?.[0]?.delta?.content;
          if (token) {
            full += token;
            onToken(token);
          }
        } catch {
          /* ignore keep-alive / partial frames */
        }
      }
    }
    return full;
  } finally {
    clearTimeout(timer);
  }
}

/** OpenAI-compatible batched embeddings (OpenAI, Ollama, Gemini). */
async function openaiCompatEmbed(
  baseUrl: string,
  key: string,
  model: string,
  texts: string[],
): Promise<number[][]> {
  const out: number[][] = [];
  const BATCH = 96;
  for (let i = 0; i < texts.length; i += BATCH) {
    const res = await fetch(`${baseUrl}/embeddings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, input: texts.slice(i, i + BATCH) }),
    });
    if (!res.ok) throw new Error(`embeddings failed: ${res.status} ${await res.text()}`);
    const json = (await res.json()) as { data: { embedding: number[] }[] };
    for (const d of json.data) out.push(d.embedding);
  }
  return out;
}

/** Anthropic Messages API streaming. temperature omitted — Opus 4.8 rejects it (400). */
async function anthropicAnswer(
  system: string,
  user: string,
  onToken: (t: string) => void,
): Promise<string> {
  const res = await fetch(`${config.ai.anthropic.baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.ai.anthropic.key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.ai.anthropic.model,
      max_tokens: config.ai.anthropic.maxTokens,
      stream: true,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok || !res.body) throw new Error(`chat failed: ${res.status} ${await res.text()}`);
  let full = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      try {
        const evt = JSON.parse(trimmed.slice(5).trim());
        if (evt?.type === 'content_block_delta' && evt?.delta?.type === 'text_delta') {
          const token = evt.delta.text;
          if (token) {
            full += token;
            onToken(token);
          }
        }
      } catch {
        /* ignore keep-alive / partial frames */
      }
    }
  }
  return full;
}

// ---------------------------------------------------------------------------
// Mock — deterministic, zero-key. Bag-of-words embeddings + extractive answers.
// ---------------------------------------------------------------------------
const MOCK_STOP = new Set(
  'the and for are was were you your our their this that with from what which who how does did can will would should could have has had been being into over under about between'.split(
    ' ',
  ),
);
const MOCK_EMBED_DIM = 512;

function mockVec(text: string): number[] {
  const v = new Array(MOCK_EMBED_DIM).fill(0);
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (w) => w.length > 2 && !MOCK_STOP.has(w),
  );
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) {
      h ^= w.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    v[Math.abs(h) % MOCK_EMBED_DIM] += 1;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

async function mockAnswer(_system: string, user: string, onToken: (t: string) => void): Promise<string> {
  const ctx = user.split('CONTEXT:')[1] ?? user;
  const m = ctx.match(/\[1\][^\n]*\n([\s\S]*?)(?:\n\[\d+\]|\nQUESTION:|$)/);
  const firstChunk = (m?.[1] ?? '').trim().slice(0, 600);
  const reply =
    firstChunk.length > 0
      ? `Based on your documents [1]:\n\n${firstChunk}`
      : "I couldn't find this in your documents.";
  for (const word of reply.split(' ')) {
    onToken(word + ' ');
    await new Promise((r) => setTimeout(r, 4));
  }
  return reply;
}

// ---------------------------------------------------------------------------
// Embedding backend — FIXED at startup.
// ---------------------------------------------------------------------------
type Kind = 'query' | 'document';
type Embedder = { name: string; dim: number; embed(texts: string[], kind?: Kind): Promise<number[][]> };

// nomic-embed-text is trained with asymmetric prefixes; without them, a question and the
// passage that answers it land further apart and the similarity floor wrongly refuses.
function nomicPrefix(texts: string[], kind: Kind): string[] {
  const p = kind === 'query' ? 'search_query: ' : 'search_document: ';
  return texts.map((t) => p + t);
}

function resolveEmbedProvider(): string {
  const p = config.ai.embedProvider;
  if (p) return p;
  // Auto: prefer whatever has credentials, else mock. (Ollama is local; assume present
  // only when explicitly chosen, so auto never silently depends on a daemon.)
  if (config.ai.openai.key && !config.ai.openai.baseUrl.includes('11434')) return 'openai';
  if (config.ai.gemini.key) return 'gemini';
  return 'mock';
}

function buildEmbedder(): Embedder {
  switch (resolveEmbedProvider()) {
    case 'ollama': {
      const m = config.ai.ollama.embedModel;
      const isNomic = m.includes('nomic');
      return {
        name: 'ollama',
        dim: 768,
        embed: (t, kind = 'document') =>
          openaiCompatEmbed(config.ai.ollama.baseUrl, 'ollama', m, isNomic ? nomicPrefix(t, kind) : t),
      };
    }
    case 'openai':
      return { name: 'openai', dim: 1536, embed: (t) => openaiCompatEmbed(config.ai.openai.baseUrl, config.ai.openai.key, config.ai.openai.embedModel, t) };
    case 'gemini':
      return { name: 'gemini', dim: 768, embed: (t) => openaiCompatEmbed(config.ai.gemini.baseUrl, config.ai.gemini.key, config.ai.gemini.embedModel, t) };
    default:
      return { name: 'mock', dim: MOCK_EMBED_DIM, embed: (t) => Promise.resolve(t.map(mockVec)) };
  }
}

const embedder = buildEmbedder();

// ---------------------------------------------------------------------------
// Answer models — SWITCHABLE at runtime.
// ---------------------------------------------------------------------------
export interface AnswerModel {
  id: string;
  label: string;
  model: string;
  available: boolean;
  answer: (system: string, user: string, onToken: (t: string) => void) => Promise<string>;
}

const ANSWER_MODELS: AnswerModel[] = [
  {
    id: 'ollama',
    label: `Ollama · ${config.ai.ollama.chatModel}`,
    model: config.ai.ollama.chatModel,
    available: true, // local; errors clearly if the daemon isn't running
    answer: (s, u, cb) => openaiCompatAnswer(config.ai.ollama.baseUrl, 'ollama', config.ai.ollama.chatModel, s, u, cb),
  },
  {
    id: 'gemini',
    label: `Gemini · ${config.ai.gemini.chatModel}`,
    model: config.ai.gemini.chatModel,
    available: Boolean(config.ai.gemini.key),
    answer: (s, u, cb) => openaiCompatAnswer(config.ai.gemini.baseUrl, config.ai.gemini.key, config.ai.gemini.chatModel, s, u, cb),
  },
  {
    id: 'openai',
    label: `OpenAI · ${config.ai.openai.chatModel}`,
    model: config.ai.openai.chatModel,
    available: Boolean(config.ai.openai.key) && !config.ai.openai.baseUrl.includes('11434'),
    answer: (s, u, cb) => openaiCompatAnswer(config.ai.openai.baseUrl, config.ai.openai.key, config.ai.openai.chatModel, s, u, cb),
  },
  {
    id: 'anthropic',
    label: `Claude · ${config.ai.anthropic.model}`,
    model: config.ai.anthropic.model,
    available: Boolean(config.ai.anthropic.key),
    answer: anthropicAnswer,
  },
  {
    id: 'mock',
    label: 'Mock (no key)',
    model: 'deterministic',
    available: true,
    answer: mockAnswer,
  },
];

function firstAvailableId(): string {
  // Prefer a real model over mock when picking a default.
  const real = ANSWER_MODELS.find((m) => m.available && m.id !== 'mock');
  return real?.id ?? 'mock';
}

let activeAnswerId =
  config.ai.defaultAnswer && ANSWER_MODELS.find((m) => m.id === config.ai.defaultAnswer && m.available)
    ? config.ai.defaultAnswer
    : firstAvailableId();

export function listAnswerModels(): Array<Omit<AnswerModel, 'answer'> & { active: boolean }> {
  return ANSWER_MODELS.map(({ answer: _a, ...m }) => ({ ...m, active: m.id === activeAnswerId }));
}

export function setActiveAnswer(id: string): void {
  const m = ANSWER_MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown model: ${id}`);
  if (!m.available) throw new Error(`Model "${id}" is not configured (no API key).`);
  activeAnswerId = id;
}

export function activeAnswer(): { id: string; label: string } {
  const m = ANSWER_MODELS.find((x) => x.id === activeAnswerId)!;
  return { id: m.id, label: m.label };
}

export const ai: AIProvider = {
  embeddingDim: embedder.dim,
  embed: (texts, kind) => embedder.embed(texts, kind),
  answer: (system, user, onToken) => {
    const m = ANSWER_MODELS.find((x) => x.id === activeAnswerId)!;
    return m.answer(system, user, onToken);
  },
};

// Embedding backend name (fixed) — reported by the health endpoint.
export const aiProviderName = embedder.name;

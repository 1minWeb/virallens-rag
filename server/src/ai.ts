import { config } from './config';

/**
 * One interface for both AI capabilities we need. Everything else in the app talks
 * to this, never to a vendor SDK directly — so swapping OpenAI for Gemini/Ollama/etc.
 * is a single-file change, and tests can inject the deterministic mock.
 */
export interface AIProvider {
  /** The embedding vector length this provider produces. */
  readonly embeddingDim: number;
  /** Embed a batch of texts. Returns one vector per input, order-preserved. */
  embed(texts: string[]): Promise<number[][]>;
  /**
   * Stream a grounded answer. `onToken` is called with incremental text.
   * Returns the full concatenated answer.
   */
  answer(
    system: string,
    user: string,
    onToken: (t: string) => void,
  ): Promise<string>;
}

// ---------------------------------------------------------------------------
// OpenAI provider (REST via fetch — no SDK dependency to keep the tree small).
// ---------------------------------------------------------------------------
class OpenAIProvider implements AIProvider {
  readonly embeddingDim = 1536; // text-embedding-3-small

  private async post(pathname: string, body: unknown): Promise<Response> {
    return fetch(`${config.ai.openaiBaseUrl}${pathname}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.ai.openaiKey}`,
      },
      body: JSON.stringify(body),
    });
  }

  async embed(texts: string[]): Promise<number[][]> {
    // OpenAI accepts batched input; cap batch size to stay well under limits.
    const out: number[][] = [];
    const BATCH = 96;
    for (let i = 0; i < texts.length; i += BATCH) {
      const slice = texts.slice(i, i + BATCH);
      const res = await this.post('/embeddings', {
        model: config.ai.embeddingModel,
        input: slice,
      });
      if (!res.ok) throw new Error(`embeddings failed: ${res.status} ${await res.text()}`);
      const json = (await res.json()) as { data: { embedding: number[] }[] };
      for (const d of json.data) out.push(d.embedding);
    }
    return out;
  }

  async answer(system: string, user: string, onToken: (t: string) => void): Promise<string> {
    const res = await this.post('/chat/completions', {
      model: config.ai.chatModel,
      temperature: 0, // deterministic, grounded — we never want creative drift here
      stream: true,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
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
  }
}

// ---------------------------------------------------------------------------
// Mock provider — lets the whole app run end-to-end with NO api key.
// Embeddings are deterministic bag-of-words hashes (so cosine reflects real
// token overlap), and answers are extractive (return the most relevant
// retrieved context). Not production quality — a zero-config dev/CI path.
// ---------------------------------------------------------------------------
const MOCK_STOP = new Set(
  'the and for are was were you your our their this that with from what which who how does did can will would should could have has had been being into over under about between'.split(
    ' ',
  ),
);

const MOCK_EMBED_DIM = 512;

// Deterministic bag-of-words hash embedding, shared by the mock provider and used as the
// zero-key retrieval fallback for the Anthropic provider (which has no embeddings API).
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

// ---------------------------------------------------------------------------
// Anthropic / Claude provider — real answer synthesis via the Messages API.
// Raw fetch (matching OpenAIProvider's no-SDK house style). Anthropic has no
// embeddings endpoint, so embeddings come from OpenAI when a key is present,
// else the deterministic mock embedder — answers are real Claude either way.
// NOTE: `temperature` is intentionally omitted — Opus 4.8 rejects it with a 400.
// ---------------------------------------------------------------------------
class AnthropicProvider implements AIProvider {
  private readonly openaiEmbed = Boolean(config.ai.openaiKey);
  readonly embeddingDim = this.openaiEmbed ? 1536 : MOCK_EMBED_DIM;

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.openaiEmbed) return texts.map((t) => mockVec(t));
    const out: number[][] = [];
    const BATCH = 96;
    for (let i = 0; i < texts.length; i += BATCH) {
      const res = await fetch(`${config.ai.openaiBaseUrl}/embeddings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.ai.openaiKey}` },
        body: JSON.stringify({ model: config.ai.embeddingModel, input: texts.slice(i, i + BATCH) }),
      });
      if (!res.ok) throw new Error(`embeddings failed: ${res.status} ${await res.text()}`);
      const json = (await res.json()) as { data: { embedding: number[] }[] };
      for (const d of json.data) out.push(d.embedding);
    }
    return out;
  }

  async answer(system: string, user: string, onToken: (t: string) => void): Promise<string> {
    const res = await fetch(`${config.ai.anthropicBaseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.ai.anthropicKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.ai.anthropicModel,
        max_tokens: config.ai.anthropicMaxTokens,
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
        const data = trimmed.slice(5).trim();
        try {
          const evt = JSON.parse(data);
          // Streamed text arrives as content_block_delta → delta.text_delta.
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
}

class MockProvider implements AIProvider {
  readonly embeddingDim = MOCK_EMBED_DIM;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => mockVec(t));
  }

  async answer(_system: string, user: string, onToken: (t: string) => void): Promise<string> {
    // The user prompt already contains the retrieved, numbered context. In mock mode
    // we return a transparent extractive answer so the UI/citation flow is fully testable.
    const ctx = user.split('CONTEXT:')[1] ?? user;
    // Grab the body of the first source: text after "[1] (...)" up to the next "[n]" or QUESTION.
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
}

function makeProvider(): AIProvider {
  switch (config.ai.provider) {
    case 'anthropic':
      return new AnthropicProvider();
    case 'openai':
      return new OpenAIProvider();
    default:
      return new MockProvider();
  }
}

export const ai: AIProvider = makeProvider();

export const aiProviderName = config.ai.provider;

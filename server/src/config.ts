import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';

dotenv.config();

// Known weak/placeholder secrets that must never be accepted — especially in production,
// where a shipped default would let anyone forge any user's session (defeating isolation).
const WEAK_SECRETS = new Set([
  'dev-insecure-secret-change-me',
  'please-change-this-in-production',
  'change-me',
  'secret',
]);

function resolveJwtSecret(): string {
  const v = process.env.JWT_SECRET;
  // An explicit known-placeholder is a deployment mistake — refuse it outright, in any
  // environment. Someone chose it; it must not be allowed to sign real sessions.
  if (v && WEAK_SECRETS.has(v)) {
    throw new Error('JWT_SECRET is set to a known placeholder — set a strong, unique value (refusing to start).');
  }
  if (v) return v;
  // Unset (incl. zero-config Docker): mint a random ephemeral secret so no publicly-known
  // key is ever valid. Sessions reset on restart — set JWT_SECRET to persist them.
  // eslint-disable-next-line no-console
  console.warn('[config] JWT_SECRET not set — using a random ephemeral secret (sessions reset on restart). Set JWT_SECRET to persist sessions.');
  return crypto.randomBytes(32).toString('hex');
}

export const config = {
  port: parseInt(process.env.PORT ?? '4000', 10),
  webOrigins: (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim()),
  jwtSecret: resolveJwtSecret(),
  dbPath: path.resolve(process.env.DB_PATH ?? './data/app.db'),
  // Where original uploaded PDFs are stored so the in-app viewer can render them.
  // Files are named by document UUID (never the user's filename) — SEC-24.
  filesDir: path.resolve(process.env.FILES_DIR ?? './data/files'),
  isProd: process.env.NODE_ENV === 'production',
  // Only mark the auth cookie `secure` when actually served over HTTPS. Keyed off an
  // explicit flag (not NODE_ENV) so the one-command http://localhost docker run still
  // works; set COOKIE_SECURE=true behind TLS in a real deployment.
  cookieSecure: process.env.COOKIE_SECURE === 'true',

  ai: {
    // Embedding backend is FIXED for a database's lifetime (vectors of different models
    // can't be compared). The ANSWER model is switchable at runtime (see ai.ts) because
    // answers don't touch stored vectors. EMBED_PROVIDER: ollama | openai | gemini | mock.
    embedProvider: (process.env.EMBED_PROVIDER ?? '') as string,
    // Default active answer model id; empty → first available at startup.
    defaultAnswer: process.env.ANSWER_MODEL ?? '',
    ollama: {
      baseUrl: process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1',
      chatModel: process.env.OLLAMA_CHAT_MODEL ?? 'qwen2.5:7b',
      embedModel: process.env.OLLAMA_EMBED_MODEL ?? 'nomic-embed-text',
    },
    openai: {
      key: process.env.OPENAI_API_KEY ?? '',
      baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
      chatModel: process.env.CHAT_MODEL ?? 'gpt-4o-mini',
      embedModel: process.env.EMBEDDING_MODEL ?? 'text-embedding-3-small',
    },
    gemini: {
      key: process.env.GEMINI_API_KEY ?? '',
      baseUrl: process.env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta/openai',
      chatModel: process.env.GEMINI_CHAT_MODEL ?? 'gemini-flash-latest',
      embedModel: process.env.GEMINI_EMBED_MODEL ?? 'text-embedding-004',
    },
    anthropic: {
      key: process.env.ANTHROPIC_API_KEY ?? '',
      baseUrl: process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com',
      model: process.env.ANTHROPIC_MODEL ?? 'claude-opus-4-8',
      maxTokens: parseInt(process.env.ANTHROPIC_MAX_TOKENS ?? '1024', 10),
    },
  },
};

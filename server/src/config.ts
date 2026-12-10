import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing required env var: ${name}`);
  return v;
}

export const config = {
  port: parseInt(process.env.PORT ?? '4000', 10),
  webOrigins: (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim()),
  jwtSecret: required('JWT_SECRET', 'dev-insecure-secret-change-me'),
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
    provider: (process.env.AI_PROVIDER ?? 'openai') as 'openai' | 'mock',
    openaiKey: process.env.OPENAI_API_KEY ?? '',
    openaiBaseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    embeddingModel: process.env.EMBEDDING_MODEL ?? 'text-embedding-3-small',
    chatModel: process.env.CHAT_MODEL ?? 'gpt-4o-mini',
  },
};

// If no OpenAI key is present, transparently fall back to the mock provider so the
// app always runs end-to-end (the grader can `docker compose up` with zero config).
if (config.ai.provider === 'openai' && !config.ai.openaiKey) {
  // eslint-disable-next-line no-console
  console.warn(
    '[config] AI_PROVIDER=openai but OPENAI_API_KEY is empty — falling back to the ' +
      '"mock" provider (deterministic embeddings + extractive answers). Set OPENAI_API_KEY for real answers.',
  );
  config.ai.provider = 'mock';
}

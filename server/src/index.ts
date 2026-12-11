import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { aiProviderName, activeAnswer } from './ai';
import './db'; // open DB + run migrations on boot
import { authRouter, requireAuth } from './auth';
import { documentsRouter } from './documents';
import { chatRouter } from './chat';
import { conversationsRouter } from './conversations';
import { modelsRouter } from './models';
import { warmupExtractor } from './chunking';

const app = express();
app.set('trust proxy', 1); // correct client IPs behind a proxy (rate limiting)

app.use(
  cors({
    origin: config.webOrigins,
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-Requested-With'],
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Light CSRF guard: cookie auth + a required custom header on mutating requests.
// Cross-site <form> posts can't set custom headers; our Next.js client always does.
// (sameSite=lax on the cookie is the primary defense; this is belt-and-suspenders.)
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.path === '/api/auth/login' || req.path === '/api/auth/signup') {
    return next();
  }
  if (req.get('X-Requested-With') !== 'fetch') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true });
// Per-IP write budget (SEC-33). Configurable (12-factor / DEV-13) so the burst from
// the eval/CI harness isn't throttled; default 40/min is the production guard.
const WRITE_MAX = parseInt(process.env.WRITE_RATE_LIMIT ?? '40', 10);
const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: WRITE_MAX, standardHeaders: true });

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, aiProvider: aiProviderName, answerModel: activeAnswer().id }),
);

app.use('/api/auth', authLimiter, authRouter);
app.use('/api/documents', requireAuth, writeLimiter, documentsRouter);
app.use('/api/chat', requireAuth, writeLimiter, chatRouter);
app.use('/api/conversations', requireAuth, writeLimiter, conversationsRouter);
app.use('/api/models', requireAuth, writeLimiter, modelsRouter);

// Global error handler — log server-side, return a generic message. Never serialize
// exceptions/queries/rows to the client (would risk leaking another tenant's data).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  // eslint-disable-next-line no-console
  console.error('[error]', err?.message ?? err);
  if (res.headersSent) return;
  const status = err?.message?.includes('File too large') ? 413 : 400;
  res.status(status).json({ error: err?.message?.includes('File too large') ? 'File too large (max 100MB).' : 'Request failed.' });
});

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`[server] listening on :${config.port} (AI provider: ${aiProviderName})`);
  // Warm the PDF extractor so the first real upload doesn't absorb pdf.js cold-start.
  warmupExtractor().catch(() => {});
});

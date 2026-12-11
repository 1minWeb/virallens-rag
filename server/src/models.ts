import { Router } from 'express';
import { listAnswerModels, setActiveAnswer, aiProviderName } from './ai';

/**
 * Model switcher. The ANSWER model is runtime-switchable (answers don't touch stored
 * vectors); the embedding backend is fixed for the DB's lifetime and reported read-only.
 * This selection is server-global (single-tenant dev app) — not per-user.
 */
export const modelsRouter = Router();

modelsRouter.get('/', (_req, res) => {
  res.json({ embedding: aiProviderName, answerModels: listAnswerModels() });
});

modelsRouter.post('/', (req, res) => {
  const id = String(req.body?.id ?? '');
  try {
    setActiveAnswer(id);
    res.json({ answerModels: listAnswerModels() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message ?? 'Could not switch model.' });
  }
});

import { Router, Response } from 'express';
import { AuthedRequest } from './auth';
import { answerQuestion } from './rag';

export const chatRouter = Router();

/**
 * POST /chat  { question }
 * Server-Sent Events: streams the ANSWER token-by-token, then a final `done`
 * event with the resolved citations. We validate grounding BEFORE streaming, so
 * the UI never renders an answer that failed the self-check — only a validated
 * answer or an honest refusal is ever shown.
 */
chatRouter.post('/', async (req: AuthedRequest, res: Response) => {
  const question = String(req.body?.question ?? '').trim();
  if (!question) return res.status(400).json({ error: 'Ask a question.' });
  if (question.length > 2000) return res.status(400).json({ error: 'Question is too long.' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  try {
    const result = await answerQuestion(req.userId!, question);
    // Stream the validated answer with a natural cadence.
    const tokens = result.answer.split(/(\s+)/);
    for (const t of tokens) {
      send({ type: 'token', text: t });
      await new Promise((r) => setTimeout(r, 12));
    }
    send({ type: 'done', answered: result.answered, citations: result.citations });
  } catch (err) {
    send({ type: 'error', error: 'Something went wrong answering that. Please try again.' });
  } finally {
    res.end();
  }
});

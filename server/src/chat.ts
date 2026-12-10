import { Router, Response } from 'express';
import { AuthedRequest } from './auth';
import { answerQuestion } from './rag';
import { conversationRepo, messageRepo } from './repos';

export const chatRouter = Router();

/**
 * POST /chat  { question, conversationId? }
 * Server-Sent Events: streams the ANSWER token-by-token, then a final `done`
 * event with the resolved citations + persisted ids. We validate grounding BEFORE
 * streaming, so the UI never renders an answer that failed the self-check — only a
 * validated answer or an honest refusal is ever shown (ADR-0001).
 *
 * The question + answer are persisted to the conversation (M-07). A missing
 * conversationId starts a new conversation titled from the first question.
 */
chatRouter.post('/', async (req: AuthedRequest, res: Response) => {
  const userId = req.userId!;
  const question = String(req.body?.question ?? '').trim();
  const reqConvId = req.body?.conversationId ? String(req.body.conversationId) : null;
  if (!question) return res.status(400).json({ error: 'Ask a question.' });
  if (question.length > 4000) return res.status(400).json({ error: 'Question is too long (max 4000 characters).' });

  // Resolve (or create) the conversation up front so a client abort mid-stream
  // still leaves a consistent history.
  let conv = reqConvId ? conversationRepo.getForUser(userId, reqConvId) : undefined;
  if (reqConvId && !conv) return res.status(404).json({ error: 'Conversation not found.' });
  if (!conv) conv = conversationRepo.create(userId, question);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

  // Honour client disconnect (Stop button aborts the fetch -> connection closes).
  let aborted = false;
  req.on('close', () => { aborted = true; });

  try {
    // Prior turns (before this question) give follow-ups their retrieval context (AI-20).
    const history = messageRepo
      .listForConversation(userId, conv.id)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));
    // Persist the user's question immediately.
    messageRepo.add(userId, conv.id, 'user', question, true, []);
    send({ type: 'meta', conversationId: conv.id, conversationTitle: conv.title });

    const result = await answerQuestion(userId, question, history);

    // Persist the assistant message (full text) so history is complete even if the
    // client stops mid-stream.
    const assistant = messageRepo.add(
      userId,
      conv.id,
      'assistant',
      result.answer,
      result.answered,
      result.citations,
    );
    conversationRepo.touch(userId, conv.id);

    // Stream the validated answer with a natural cadence; stop early if the client left.
    const tokens = result.answer.split(/(\s+)/);
    for (const t of tokens) {
      if (aborted) break;
      send({ type: 'token', text: t });
      await new Promise((r) => setTimeout(r, 12));
    }
    if (!aborted) {
      send({
        type: 'done',
        answered: result.answered,
        citations: result.citations,
        messageId: assistant.id,
        conversationId: conv.id,
      });
    }
  } catch (err) {
    if (!aborted) send({ type: 'error', error: 'Something went wrong answering that. Please try again.' });
  } finally {
    res.end();
  }
});

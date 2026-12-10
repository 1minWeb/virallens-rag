import { Router, Response } from 'express';
import { AuthedRequest } from './auth';
import { conversationRepo, messageRepo, feedbackRepo } from './repos';

export const conversationsRouter = Router();

// List conversations for the signed-in user (history sidebar — FR-40).
conversationsRouter.get('/', (req: AuthedRequest, res: Response) => {
  res.json({ conversations: conversationRepo.listForUser(req.userId!) });
});

// Reopen a conversation: its messages (with resolved citations) in order.
conversationsRouter.get('/:id/messages', (req: AuthedRequest, res: Response) => {
  const conv = conversationRepo.getForUser(req.userId!, req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
  const rows = messageRepo.listForConversation(req.userId!, req.params.id);
  const messages = rows.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    answered: m.answered === 1,
    citations: safeParse(m.citations),
    created_at: m.created_at,
  }));
  res.json({ conversation: conv, messages });
});

conversationsRouter.patch('/:id', (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title ?? '').trim();
  if (!title) return res.status(400).json({ error: 'Title is required.' });
  const ok = conversationRepo.rename(req.userId!, req.params.id, title);
  if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ ok: true });
});

conversationsRouter.delete('/:id', (req: AuthedRequest, res: Response) => {
  const ok = conversationRepo.delete(req.userId!, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ ok: true });
});

// Answer feedback (M-17 / FB-01/02). Thumbs down carries a reason + optional comment.
const DOWN_REASONS = new Set([
  'wrong-answer',
  'wrong-or-missing-citation',
  'incomplete',
  'not-in-doc-but-should-be',
  'too-long-or-short',
  'slow',
  'other',
]);

conversationsRouter.post('/messages/:id/feedback', (req: AuthedRequest, res: Response) => {
  const msg = messageRepo.getForUser(req.userId!, req.params.id);
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  const rating = req.body?.rating;
  if (rating !== 'up' && rating !== 'down') {
    return res.status(400).json({ error: 'rating must be "up" or "down".' });
  }
  const reason = rating === 'down' ? String(req.body?.reason ?? '') : undefined;
  if (rating === 'down' && reason && !DOWN_REASONS.has(reason)) {
    return res.status(400).json({ error: 'Invalid reason.' });
  }
  const comment = req.body?.comment ? String(req.body.comment).slice(0, 500) : undefined;
  feedbackRepo.set(req.userId!, msg.id, rating, reason, comment);
  res.json({ ok: true });
});

function safeParse(s: string): unknown[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { Citation, DownReason } from '@/lib/api';
import { Icon } from './icons';

export interface Message {
  id: string;
  dbId?: string; // persisted message id (for feedback)
  role: 'user' | 'assistant';
  text: string;
  answered?: boolean;
  citations?: Citation[];
  streaming?: boolean;
  feedback?: 'up' | 'down';
}

const EXAMPLES = ['Summarize this document', 'What are the key dates or deadlines?', 'What are the payment terms?'];
const MAX_CHARS = 4000;

export function ChatPanel({
  messages,
  busy,
  hasDocs,
  userEmail,
  scopeLabel,
  onSend,
  onStop,
  onLogout,
  onCitation,
  onFeedback,
}: {
  messages: Message[];
  busy: boolean;
  hasDocs: boolean;
  userEmail: string;
  scopeLabel: string;
  onSend: (q: string) => void;
  onStop: () => void;
  onLogout: () => void;
  onCitation: (c: Citation) => void;
  onFeedback: (dbId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) => void;
}) {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  function submit(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    onSend(question.slice(0, MAX_CHARS));
    setInput('');
  }

  const overLimit = input.length > MAX_CHARS;

  return (
    <section className="flex w-full max-w-[520px] shrink-0 flex-col">
      <header className="flex items-center justify-between border-b border-black/[0.06] px-5 py-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-white">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg>
            </span>
            <h1 className="text-[14px] font-semibold tracking-tight">Lens</h1>
          </div>
          <p className="mt-0.5 text-[11px] text-ink/40">Answers come only from your uploaded documents.</p>
        </div>
        <div className="flex items-center gap-3 text-[12px] text-ink/50">
          <span className="hidden sm:inline">{userEmail}</span>
          <button onClick={onLogout} className="rounded-md px-2 py-1 hover:bg-black/5">Sign out</button>
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto max-w-2xl space-y-5">
          {messages.length === 0 && (
            <div className="mt-6 rounded-2xl border border-black/[0.06] bg-white p-6 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon.Spark /></div>
              <h3 className="text-[15px] font-semibold">Ask anything about your documents</h3>
              <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink/50">
                {hasDocs
                  ? 'Every answer is grounded in your files and shows its sources. Click a citation to jump to the exact page.'
                  : 'Upload a PDF on the left to get started.'}
              </p>
              {hasDocs && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {EXAMPLES.map((ex) => (
                    <button key={ex} onClick={() => submit(ex)}
                      className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-[12px] text-ink/70 transition hover:border-accent/40 hover:text-accent">
                      {ex}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {messages.map((m) =>
            m.role === 'user' ? (
              <UserBubble key={m.id} text={m.text} />
            ) : (
              <Assistant key={m.id} m={m} onCitation={onCitation} onFeedback={onFeedback} />
            ),
          )}
        </div>
      </div>

      <div className="border-t border-black/[0.06] px-5 py-4">
        {hasDocs && (
          <div className="mx-auto mb-2 flex max-w-2xl items-center gap-1.5 text-[11px] text-ink/45">
            <span className="rounded-full bg-black/[0.04] px-2 py-0.5 font-medium text-ink/55">Scope</span>
            <span className="truncate">{scopeLabel}</span>
          </div>
        )}
        <form
          onSubmit={(e) => { e.preventDefault(); submit(input); }}
          className="mx-auto flex max-w-2xl items-end gap-2 rounded-2xl border border-black/10 bg-white p-2 shadow-sm focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/15"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input); } }}
            placeholder={hasDocs ? 'Ask about deadlines, totals, definitions…' : 'Upload a document to begin'}
            disabled={!hasDocs}
            rows={1}
            aria-label="Ask a question about your documents"
            className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] outline-none placeholder:text-ink/35 disabled:opacity-50"
          />
          {input.length > MAX_CHARS - 300 && (
            <span className={`self-end pb-2 text-[10px] tabular-nums ${overLimit ? 'text-red-500' : 'text-ink/35'}`}>{input.length}/{MAX_CHARS}</span>
          )}
          {busy ? (
            <button
              type="button" onClick={onStop} aria-label="Stop generating"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink/80 text-white transition hover:bg-ink"
            >
              <Icon.Stop />
            </button>
          ) : (
            <button
              type="submit" disabled={!input.trim() || overLimit}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition hover:bg-accent/90 disabled:opacity-40"
            >
              <Icon.Send />
            </button>
          )}
        </form>
        <p className="mx-auto mt-2 max-w-2xl text-center text-[10.5px] text-ink/35">
          Answers come from your documents and may contain errors — check the citations.
        </p>
      </div>
    </section>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-accent px-4 py-2.5 text-[14px] text-white">{text}</div>
    </div>
  );
}

function Assistant({
  m,
  onCitation,
  onFeedback,
}: {
  m: Message;
  onCitation: (c: Citation) => void;
  onFeedback: (dbId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) => void;
}) {
  const byRef = new Map((m.citations ?? []).map((c) => [c.ref, c]));

  // Honest "I don't know" — a calm informational card, never a red error.
  if (m.answered === false && !m.streaming) {
    return (
      <div className="flex animate-fade-up items-start gap-2 rounded-2xl border border-amber-200/70 bg-amber-50/60 px-4 py-3 text-[13.5px] text-amber-900">
        <span className="mt-0.5 text-amber-500"><Icon.Info /></span>
        <div>
          <p className="font-medium">I couldn’t find this in your documents.</p>
          <p className="mt-0.5 text-amber-800/70">Try rephrasing, or upload a document that covers it. Lens won’t guess an answer that isn’t in your files.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="animate-fade-up">
      <div className="text-[14.5px] leading-relaxed text-ink/90">
        <AnswerText text={m.text} byRef={byRef} onCitation={onCitation} />
        {m.streaming && <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-accent align-middle" />}
      </div>
      {!m.streaming && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {m.citations && m.citations.length > 0 && (
            <>
              <span className="text-[11px] font-medium text-ink/40">Sources</span>
              {m.citations.map((c) => (
                <button key={c.ref} onClick={() => onCitation(c)} title={c.quote}
                  className="group inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-2 py-0.5 text-[11px] text-ink/60 transition hover:border-accent/40 hover:text-accent">
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-accent-soft text-[9px] font-semibold text-accent group-hover:bg-accent group-hover:text-white">{c.ref}</span>
                  {c.documentName} · p.{c.page}
                </button>
              ))}
            </>
          )}
          {m.dbId && <FeedbackControls dbId={m.dbId} current={m.feedback} onFeedback={onFeedback} />}
        </div>
      )}
    </div>
  );
}

const DOWN_REASONS: { key: DownReason; label: string }[] = [
  { key: 'wrong-answer', label: 'Wrong answer' },
  { key: 'wrong-or-missing-citation', label: 'Wrong / missing citation' },
  { key: 'incomplete', label: 'Incomplete' },
  { key: 'not-in-doc-but-should-be', label: 'Not in my document but should be' },
  { key: 'too-long-or-short', label: 'Too long / too short' },
  { key: 'slow', label: 'Slow' },
  { key: 'other', label: 'Other' },
];

function FeedbackControls({
  dbId,
  current,
  onFeedback,
}: {
  dbId: string;
  current?: 'up' | 'down';
  onFeedback: (dbId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) => void;
}) {
  const [rating, setRating] = useState<'up' | 'down' | undefined>(current);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<DownReason | null>(null);
  const [comment, setComment] = useState('');
  const [done, setDone] = useState(false);

  if (done) return <span className="ml-1 text-[11px] text-ink/40">Thanks — this helps improve answers.</span>;

  return (
    <div className="relative ml-1 flex items-center gap-0.5">
      <button
        aria-label="Good answer"
        onClick={() => { setRating('up'); setOpen(false); onFeedback(dbId, 'up'); setDone(true); }}
        className={`rounded-md p-1 transition hover:bg-black/5 ${rating === 'up' ? 'text-accent' : 'text-ink/35 hover:text-ink/60'}`}
      ><Icon.ThumbUp /></button>
      <button
        aria-label="Bad answer"
        onClick={() => { setRating('down'); setOpen((v) => !v); }}
        className={`rounded-md p-1 transition hover:bg-black/5 ${rating === 'down' ? 'text-red-500' : 'text-ink/35 hover:text-ink/60'}`}
      ><Icon.ThumbDown /></button>

      {open && (
        <div className="absolute left-0 top-7 z-20 w-64 rounded-xl border border-black/10 bg-white p-3 shadow-lg">
          <p className="mb-2 text-[11.5px] font-medium text-ink/70">What went wrong?</p>
          <div className="flex flex-wrap gap-1">
            {DOWN_REASONS.map((r) => (
              <button key={r.key} onClick={() => setReason(r.key)}
                className={`rounded-full border px-2 py-0.5 text-[11px] transition ${
                  reason === r.key ? 'border-accent bg-accent-soft text-accent' : 'border-black/10 text-ink/60 hover:border-accent/40'
                }`}
              >{r.label}</button>
            ))}
          </div>
          <textarea
            value={comment} onChange={(e) => setComment(e.target.value.slice(0, 500))}
            placeholder="Add a comment (optional)" rows={2}
            className="mt-2 w-full resize-none rounded-lg border border-black/10 bg-white px-2 py-1.5 text-[12px] outline-none focus:border-accent/50"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="rounded-lg px-2.5 py-1 text-[12px] text-ink/50 hover:bg-black/5">Cancel</button>
            <button
              onClick={() => { onFeedback(dbId, 'down', reason ?? undefined, comment || undefined); setOpen(false); setDone(true); }}
              className="rounded-lg bg-accent px-2.5 py-1 text-[12px] font-medium text-white hover:bg-accent/90"
            >Send</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Render answer text, turning [n] markers into clickable citation chips. */
function AnswerText({ text, byRef, onCitation }: { text: string; byRef: Map<number, Citation>; onCitation: (c: Citation) => void }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <span>
      {parts.map((part, i) => {
        const mm = part.match(/^\[(\d+)\]$/);
        if (mm) {
          const ref = parseInt(mm[1], 10);
          const cite = byRef.get(ref);
          if (cite) {
            return (
              <button key={i} onClick={() => onCitation(cite)} title={`${cite.documentName} · p.${cite.page}`}
                className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-accent-soft px-1 align-text-top text-[10px] font-semibold text-accent transition hover:bg-accent hover:text-white">
                {ref}
              </button>
            );
          }
        }
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
}

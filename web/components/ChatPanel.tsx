'use client';

import { useEffect, useRef, useState } from 'react';
import { Citation, DownReason } from '@/lib/api';
import { useDialog } from '@/lib/useDialog';
import { Icon } from './icons';
import { ThemeToggle } from './ThemeToggle';
import { ModelSwitcher } from './ModelSwitcher';
import { LogoTile } from './Logo';

export interface Message {
  id: string;
  dbId?: string;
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
  messages, busy, hasDocs, userEmail, scopeLabel,
  onSend, onStop, onLogout, onCitation, onFeedback, onOpenRail,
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
  onOpenRail?: () => void;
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
    <section id="chat" className="flex w-full shrink-0 flex-col bg-canvas/40 lg:max-w-[560px]">
      <header className="glass flex items-center justify-between border-b border-line/8 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <button onClick={onOpenRail} aria-label="Open documents menu" className="-ml-1 rounded-lg p-2 text-muted hover:bg-line/6 hover:text-ink md:hidden">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <LogoTile size={32} radius={12} />
          <div>
            <h1 className="relative inline-block font-display text-md font-bold leading-none tracking-tightest">
              Lens
              <span aria-hidden className="absolute -bottom-1 left-0 h-[2px] w-4 rounded-full bg-accent-grad" />
            </h1>
            <p className="mt-1.5 text-2xs leading-none text-muted">Grounded in your documents</p>
          </div>
        </div>
        <div className="flex items-center gap-1 text-xs text-muted">
          <ModelSwitcher />
          <ThemeToggle />
          <span className="mx-1 hidden max-w-[12rem] truncate sm:inline">{userEmail}</span>
          <button onClick={onLogout} title="Sign out" className="rounded-lg p-2 transition hover:bg-line/6 hover:text-ink"><Icon.Logout /></button>
        </div>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto max-w-2xl space-y-6">
          {messages.length === 0 && (
            <div className="mt-8 animate-fade-up text-center">
              <div className="relative mx-auto mb-5 flex h-16 w-16 items-center justify-center">
                <div className="absolute inset-0 animate-float rounded-2xl bg-accent-grad opacity-20 blur-xl" />
                <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-grad text-white shadow-lift"><Icon.Spark /></div>
              </div>
              <h3 className="text-lg font-semibold tracking-tight">Ask anything about your documents</h3>
              <p className="mx-auto mt-2 max-w-sm text-13 leading-relaxed text-muted">
                {hasDocs
                  ? 'Every answer is grounded in your files and cited. Click a citation to jump to the exact page.'
                  : 'Upload a PDF on the left, then ask away.'}
              </p>
              {hasDocs && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {EXAMPLES.map((ex) => (
                    <button key={ex} onClick={() => submit(ex)}
                      className="group rounded-full border border-line/10 bg-surface/60 px-3.5 py-2 text-sm text-ink/75 shadow-card transition hover:-translate-y-0.5 hover:border-accent/40 hover:text-accent">
                      {ex}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {messages.map((m) =>
            m.role === 'user' ? <UserBubble key={m.id} text={m.text} /> : <Assistant key={m.id} m={m} onCitation={onCitation} onFeedback={onFeedback} />,
          )}
        </div>
      </div>

      <div className="px-5 pb-5 pt-2">
        {hasDocs && (
          <div className="mx-auto mb-2.5 flex max-w-2xl items-center gap-2 text-2xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 font-medium text-accent-ink ring-1 ring-accent/15">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Scope
            </span>
            <span className="truncate text-muted">{scopeLabel}</span>
          </div>
        )}
        <form
          onSubmit={(e) => { e.preventDefault(); submit(input); }}
          className="ring-focus mx-auto flex max-w-2xl items-end gap-2 rounded-2xl border border-line/10 bg-surface p-2 shadow-lift transition"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input); } }}
            placeholder={hasDocs ? 'Ask about deadlines, totals, definitions…' : 'Upload a document to begin'}
            disabled={!hasDocs}
            rows={1}
            aria-label="Ask a question about your documents"
            className="max-h-36 min-h-[26px] flex-1 resize-none bg-transparent px-2.5 py-2 text-base leading-relaxed outline-none placeholder:text-muted/75 disabled:opacity-50"
          />
          {input.length > MAX_CHARS - 300 && (
            <span className={`self-end pb-2.5 text-2xs tabular-nums ${overLimit ? 'text-danger' : 'text-muted/80'}`}>{input.length}/{MAX_CHARS}</span>
          )}
          {busy ? (
            <button type="button" onClick={onStop} aria-label="Stop generating"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink/90 text-canvas transition hover:bg-ink active:scale-95">
              <Icon.Stop />
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() || overLimit} aria-label="Send"
              className="btn-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
              <Icon.Send />
            </button>
          )}
        </form>
        <p className="mx-auto mt-2.5 max-w-2xl text-center text-2xs text-muted">
          Answers come from your documents and may contain errors — check the citations.
        </p>
      </div>
    </section>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex animate-fade-up justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent-grad px-4 py-2.5 text-base text-white shadow-accent-md">{text}</div>
    </div>
  );
}

function Assistant({ m, onCitation, onFeedback }: {
  m: Message;
  onCitation: (c: Citation) => void;
  onFeedback: (dbId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) => void;
}) {
  const byRef = new Map((m.citations ?? []).map((c) => [c.ref, c]));

  if (m.answered === false && !m.streaming) {
    return (
      <div className="flex animate-fade-up items-start gap-3">
        <BotAvatar />
        <div className="flex-1 rounded-2xl rounded-tl-md border border-warn/25 bg-warn-soft px-4 py-3 text-13">
          <p className="flex items-center gap-1.5 font-semibold text-warn-ink"><Icon.Info /> I couldn’t find this in your documents.</p>
          <p className="mt-0.5 text-sm leading-relaxed text-muted">Try rephrasing, or upload a document that covers it. Lens won’t guess an answer that isn’t in your files.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex animate-fade-up items-start gap-3">
      <BotAvatar />
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl rounded-tl-md border border-line/8 bg-surface px-4 py-3 text-base leading-relaxed text-ink/90 shadow-card">
          <AnswerText text={m.text} byRef={byRef} onCitation={onCitation} />
          {m.streaming && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse rounded bg-accent align-middle" />}
        </div>
        {!m.streaming && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {m.citations && m.citations.length > 0 && (
              <>
                <span className="text-2xs font-semibold uppercase tracking-wide text-muted">Sources</span>
                {m.citations.map((c) => (
                  <button key={c.ref} onClick={() => onCitation(c)} title={c.quote}
                    className="group inline-flex items-center gap-1.5 rounded-lg border border-line/10 bg-surface px-2 py-1 text-xs text-muted shadow-sm transition hover:-translate-y-0.5 hover:border-accent/40 hover:text-accent">
                    <span className="flex h-4 w-4 items-center justify-center rounded-md bg-accent-soft text-2xs font-bold text-accent-ink group-hover:bg-accent-grad group-hover:text-white">{c.ref}</span>
                    <span className="max-w-[9rem] truncate">{c.documentName}</span>
                    <span className="text-muted/80">· p.{c.page}</span>
                  </button>
                ))}
              </>
            )}
            {m.dbId && <FeedbackControls dbId={m.dbId} current={m.feedback} onFeedback={onFeedback} />}
          </div>
        )}
      </div>
    </div>
  );
}

function BotAvatar() {
  return (
    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-grad text-white shadow-accent-sm">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M12 18v3M5.5 5.5l2 2M16.5 16.5l2 2M3 12h3M18 12h3M5.5 18.5l2-2M16.5 7.5l2-2" opacity=".6" /><circle cx="12" cy="12" r="3.2" /></svg>
    </span>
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

function FeedbackControls({ dbId, current, onFeedback }: {
  dbId: string; current?: 'up' | 'down';
  onFeedback: (dbId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) => void;
}) {
  const [rating, setRating] = useState<'up' | 'down' | undefined>(current);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<DownReason | null>(null);
  const [comment, setComment] = useState('');
  const [done, setDone] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  useDialog(open, () => setOpen(false), popRef);

  if (done) return <span className="ml-1 inline-flex items-center gap-1 text-2xs text-muted"><Icon.Check /> Thanks — this helps.</span>;

  return (
    <div className="relative ml-1 flex items-center gap-0.5">
      <button aria-label="Good answer" onClick={() => { setRating('up'); setOpen(false); onFeedback(dbId, 'up'); setDone(true); }}
        className={`rounded-lg p-1.5 transition hover:bg-line/6 ${rating === 'up' ? 'text-accent' : 'text-muted/80 hover:text-ink'}`}><Icon.ThumbUp /></button>
      <button aria-label="Bad answer" onClick={() => { setRating('down'); setOpen((v) => !v); }}
        className={`rounded-lg p-1.5 transition hover:bg-line/6 ${rating === 'down' ? 'text-danger' : 'text-muted/80 hover:text-ink'}`}><Icon.ThumbDown /></button>

      {open && (
        <div ref={popRef} role="dialog" aria-modal="true" aria-label="Report a problem with this answer" className="absolute left-0 top-9 z-20 w-72 animate-scale-in rounded-2xl border border-line/10 bg-elevated p-3.5 shadow-lift">
          <p className="mb-2.5 text-xs font-semibold text-ink/80">What went wrong?</p>
          <div className="flex flex-wrap gap-1.5">
            {DOWN_REASONS.map((r) => (
              <button key={r.key} onClick={() => setReason(r.key)}
                className={`rounded-full border px-2.5 py-1 text-2xs transition ${reason === r.key ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line/12 text-muted hover:border-accent/40 hover:text-ink'}`}>{r.label}</button>
            ))}
          </div>
          <textarea value={comment} onChange={(e) => setComment(e.target.value.slice(0, 500))} placeholder="Add a comment (optional)" rows={2}
            className="ring-focus mt-2.5 w-full resize-none rounded-xl border border-line/10 bg-canvas/40 px-2.5 py-2 text-xs outline-none" />
          <div className="mt-2.5 flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="rounded-lg px-2.5 py-1.5 text-xs text-muted hover:bg-line/6">Cancel</button>
            <button onClick={() => { onFeedback(dbId, 'down', reason ?? undefined, comment || undefined); setOpen(false); setDone(true); }}
              className="btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold">Send</button>
          </div>
        </div>
      )}
    </div>
  );
}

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
                className="mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md bg-accent-soft px-1 align-text-top text-2xs font-bold text-accent-ink transition hover:bg-accent-grad hover:text-white">{ref}</button>
            );
          }
        }
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
}

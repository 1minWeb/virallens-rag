'use client';

import { useEffect, useRef, useState } from 'react';
import { api, AnswerModelInfo } from '@/lib/api';
import { useDialog } from '@/lib/useDialog';

// Lets the user switch the answer model live (Ollama / Gemini / OpenAI / Claude / mock).
// Embeddings are fixed server-side, so switching never re-indexes documents.
export function ModelSwitcher() {
  const [models, setModels] = useState<AnswerModelInfo[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDialog(open, () => setOpen(false), ref);

  useEffect(() => {
    api.listModels().then((r) => setModels(r.answerModels)).catch(() => {});
  }, []);

  const active = models.find((m) => m.active);

  async function pick(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.setModel(id);
      setModels(r.answerModels);
      setOpen(false);
    } catch {
      /* stays on current model */
    } finally {
      setBusy(false);
    }
  }

  if (models.length === 0) return null;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Switch the answer model"
        className="flex items-center gap-1.5 rounded-lg border border-line/10 bg-surface/60 px-2.5 py-1.5 text-2xs font-medium text-muted transition hover:text-ink hover:border-line/20"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
        <span className="max-w-[9rem] truncate">{active?.label ?? 'Model'}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition ${open ? 'rotate-180' : ''}`}><path d="M6 9l6 6 6-6" /></svg>
      </button>

      {open && (
        <div role="menu" aria-label="Answer model" className="absolute right-0 z-50 mt-2 w-60 animate-scale-in overflow-hidden rounded-xl border border-line/10 bg-elevated p-1 shadow-lift">
          <p className="px-2.5 pb-1 pt-1.5 text-2xs uppercase tracking-wide text-muted/80">Answer model</p>
          {models.map((m) => (
            <button
              key={m.id}
              role="menuitemradio"
              aria-checked={m.active}
              disabled={!m.available || busy}
              onClick={() => pick(m.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-13 transition ${
                m.active ? 'bg-accent-soft text-accent-ink' : 'text-ink hover:bg-line/6'
              } ${!m.available ? 'cursor-not-allowed opacity-45' : ''}`}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.label}</span>
                {!m.available && <span className="block text-2xs text-muted">no API key</span>}
              </span>
              {m.active && (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M20 6L9 17l-5-5" /></svg>
              )}
            </button>
          ))}
          <p className="px-2.5 pb-1.5 pt-1 text-2xs leading-snug text-muted/70">Embeddings stay fixed — switching only changes who writes the answer.</p>
        </div>
      )}
    </div>
  );
}

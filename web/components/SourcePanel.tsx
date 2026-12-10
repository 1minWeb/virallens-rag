'use client';

import { useEffect, useRef } from 'react';
import { Citation } from '@/lib/api';
import { Icon } from './icons';

export function SourcePanel({ citations, activeRef }: { citations: Citation[]; activeRef: number | null }) {
  const refs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (activeRef != null) {
      refs.current[activeRef]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeRef]);

  return (
    <aside className="flex w-[22rem] shrink-0 flex-col border-l border-black/[0.06] bg-white/60">
      <div className="border-b border-black/[0.06] px-4 py-3">
        <h2 className="text-[13px] font-semibold text-ink/70">Sources</h2>
        <p className="mt-0.5 text-[11px] text-ink/40">
          {citations.length > 0 ? 'Exactly where the answer came from' : 'Citations appear here'}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {citations.length === 0 ? (
          <div className="mt-10 px-4 text-center">
            <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-canvas text-ink/30">
              <Icon.Quote />
            </div>
            <p className="text-[12px] leading-relaxed text-ink/40">
              Ask a question — every answer shows the passages it used, so you can verify it yourself.
            </p>
          </div>
        ) : (
          citations.map((c) => (
            <div
              key={c.ref}
              ref={(el) => { refs.current[c.ref] = el; }}
              className={`mb-2 rounded-xl border p-3 transition ${
                activeRef === c.ref
                  ? 'border-accent/40 animate-pulse-highlight'
                  : 'border-black/[0.06] bg-white'
              }`}
            >
              <div className="mb-1.5 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-accent text-[11px] font-semibold text-white">
                  {c.ref}
                </span>
                <span className="truncate text-[12px] font-medium">{c.documentName}</span>
                <span className="ml-auto shrink-0 rounded bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-ink/50">
                  p.{c.page}
                </span>
              </div>
              <blockquote className="border-l-2 border-accent/40 pl-2.5 text-[12px] leading-relaxed text-ink/70">
                {c.quote}
              </blockquote>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}

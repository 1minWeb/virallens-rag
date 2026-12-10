'use client';

import { useRef, useState } from 'react';
import { Doc } from '@/lib/api';
import { Icon } from './icons';

export function DocumentRail({
  documents,
  uploading,
  onUpload,
  onDelete,
}: {
  documents: Doc[];
  uploading: string | null; // filename currently ingesting, or null
  onUpload: (file: File) => void;
  onDelete: (doc: Doc) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const active = documents.filter((d) => d.status === 'active');
  const superseded = documents.filter((d) => d.status === 'superseded');

  function pick(files: FileList | null) {
    const file = files?.[0];
    if (file) onUpload(file);
  }

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-black/[0.06] bg-white/60">
      <div className="px-4 pb-2 pt-4">
        <h2 className="text-[13px] font-semibold text-ink/70">Your documents</h2>
        <p className="mt-0.5 text-[11px] text-ink/40">Private to you · {active.length} ready</p>
      </div>

      <div className="flex-1 overflow-y-auto px-3">
        {active.length === 0 && !uploading && (
          <p className="px-1 py-3 text-[12px] leading-relaxed text-ink/40">
            No documents yet. Upload a PDF to start asking questions.
          </p>
        )}

        {uploading && (
          <div className="mb-2 rounded-xl border border-accent/20 bg-accent-soft/60 p-3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-accent">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
              {uploading}
            </div>
            <div className="mt-2 flex gap-1 text-[10px] text-ink/45">
              <Step label="Reading" active /> <Step label="Chunking" active /> <Step label="Indexing" active />
            </div>
          </div>
        )}

        {active.map((doc) => (
          <div key={doc.id} className="group mb-1.5 rounded-xl border border-black/[0.06] bg-white p-3 transition hover:border-black/10 hover:shadow-sm">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 text-accent"><Icon.Doc /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{doc.name}</p>
                <p className="mt-0.5 text-[11px] text-ink/40">
                  {doc.pages} pages
                  {doc.version > 1 && (
                    <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                      v{doc.version} · current
                    </span>
                  )}
                </p>
              </div>
              <button
                onClick={() => onDelete(doc)}
                title="Delete document"
                className="shrink-0 rounded-md p-1 text-ink/30 opacity-0 transition hover:bg-red-50 hover:text-red-500 group-hover:opacity-100"
              >
                <Icon.Trash />
              </button>
            </div>
          </div>
        ))}

        {superseded.length > 0 && (
          <div className="mt-2">
            <button
              onClick={() => setShowHistory((v) => !v)}
              className="px-1 text-[11px] font-medium text-ink/40 hover:text-ink/60"
            >
              {showHistory ? '▾' : '▸'} Version history ({superseded.length})
            </button>
            {showHistory &&
              superseded.map((doc) => (
                <div key={doc.id} className="mb-1 ml-1 mt-1 rounded-lg border border-dashed border-black/10 px-3 py-2 opacity-60">
                  <p className="truncate text-[12px]">{doc.name}</p>
                  <p className="text-[10px] text-ink/40">v{doc.version} · superseded · not used for answers</p>
                </div>
              ))}
          </div>
        )}
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files); }}
        className={`m-3 cursor-pointer rounded-xl border-2 border-dashed p-4 text-center transition ${
          dragOver ? 'border-accent bg-accent-soft' : 'border-black/10 hover:border-accent/50 hover:bg-accent-soft/40'
        }`}
        onClick={() => inputRef.current?.click()}
      >
        <div className="mx-auto mb-1 flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Icon.Upload />
        </div>
        <p className="text-[12px] font-medium">Drop a PDF or browse</p>
        <p className="mt-0.5 text-[10px] text-ink/40">Up to 25MB · re-upload a file to replace it</p>
        <input ref={inputRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => pick(e.target.files)} />
      </div>
    </aside>
  );
}

function Step({ label, active }: { label: string; active?: boolean }) {
  return <span className={`rounded px-1.5 py-0.5 ${active ? 'bg-accent/10 text-accent' : 'bg-black/5'}`}>{label}</span>;
}

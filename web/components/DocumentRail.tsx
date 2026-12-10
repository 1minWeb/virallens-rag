'use client';

import { useRef, useState } from 'react';
import { Conversation, Doc } from '@/lib/api';
import { Icon } from './icons';

export function DocumentRail({
  documents,
  uploading,
  activeDocId,
  onOpenDoc,
  onUpload,
  onDelete,
  conversations,
  activeConversationId,
  onNewChat,
  onOpenConversation,
  onRenameConversation,
  onDeleteConversation,
}: {
  documents: Doc[];
  uploading: string | null; // filename currently ingesting, or null
  activeDocId: string | null;
  onOpenDoc: (doc: Doc) => void;
  onUpload: (files: File[]) => void;
  onDelete: (doc: Doc) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onNewChat: () => void;
  onOpenConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [tab, setTab] = useState<'docs' | 'chats'>('docs');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const active = documents.filter((d) => d.status === 'active');
  const superseded = documents.filter((d) => d.status === 'superseded');

  function pick(files: FileList | null) {
    if (!files || files.length === 0) return;
    onUpload(Array.from(files)); // multi-file batch (FR-01)
  }

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-black/[0.06] bg-white/60">
      {/* tabs */}
      <div className="flex gap-1 px-3 pt-3">
        <TabBtn label="Documents" active={tab === 'docs'} onClick={() => setTab('docs')} count={active.length} />
        <TabBtn label="Chats" active={tab === 'chats'} onClick={() => setTab('chats')} count={conversations.length} />
      </div>

      {tab === 'docs' ? (
        <div className="flex-1 overflow-y-auto px-3 pt-2">
          {active.length === 0 && !uploading && (
            <p className="px-1 py-3 text-[12px] leading-relaxed text-ink/40">
              No documents yet. Upload a PDF to start reading and asking questions.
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
            <div
              key={doc.id}
              onClick={() => onOpenDoc(doc)}
              className={`group mb-1.5 cursor-pointer rounded-xl border p-3 transition hover:shadow-sm ${
                activeDocId === doc.id ? 'border-accent/50 bg-accent-soft/50' : 'border-black/[0.06] bg-white hover:border-black/10'
              }`}
            >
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
                  onClick={(e) => { e.stopPropagation(); onDelete(doc); }}
                  title="Delete document"
                  aria-label={`Delete ${doc.name}`}
                  className="shrink-0 rounded-md p-1 text-ink/30 opacity-0 transition hover:bg-red-50 hover:text-red-500 focus:opacity-100 group-hover:opacity-100"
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
      ) : (
        <div className="flex-1 overflow-y-auto px-3 pt-2">
          <button
            onClick={onNewChat}
            className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-black/10 bg-white py-2 text-[12.5px] font-medium text-ink/70 transition hover:border-accent/40 hover:text-accent"
          >
            <Icon.Plus /> New chat
          </button>
          {conversations.length === 0 && (
            <p className="px-1 py-2 text-[12px] leading-relaxed text-ink/40">No conversations yet. Ask a question to start one.</p>
          )}
          {conversations.map((c) => (
            <div
              key={c.id}
              onClick={() => onOpenConversation(c.id)}
              className={`group mb-1 flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 transition ${
                activeConversationId === c.id ? 'border-accent/40 bg-accent-soft/50' : 'border-transparent hover:bg-black/[0.03]'
              }`}
            >
              <span className="shrink-0 text-ink/35"><Icon.Chat /></span>
              {renaming === c.id ? (
                <input
                  autoFocus
                  value={renameText}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenameText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { onRenameConversation(c.id, renameText.trim() || c.title); setRenaming(null); }
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  onBlur={() => { onRenameConversation(c.id, renameText.trim() || c.title); setRenaming(null); }}
                  className="min-w-0 flex-1 rounded border border-accent/40 bg-white px-1 py-0.5 text-[12.5px] outline-none"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink/75">{c.title}</span>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); setRenaming(c.id); setRenameText(c.title); }}
                title="Rename" aria-label="Rename conversation"
                className="shrink-0 rounded p-1 text-ink/30 opacity-0 hover:bg-black/5 hover:text-ink/60 focus:opacity-100 group-hover:opacity-100"
              ><Icon.Pencil /></button>
              <button
                onClick={(e) => { e.stopPropagation(); onDeleteConversation(c.id); }}
                title="Delete conversation" aria-label="Delete conversation"
                className="shrink-0 rounded p-1 text-ink/30 opacity-0 hover:bg-red-50 hover:text-red-500 focus:opacity-100 group-hover:opacity-100"
              ><Icon.Trash /></button>
            </div>
          ))}
        </div>
      )}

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
        <p className="text-[12px] font-medium">Drop PDFs or browse</p>
        <p className="mt-0.5 text-[10px] text-ink/40">Up to 100MB each · re-upload a file to replace it</p>
        <input ref={inputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => pick(e.target.files)} />
      </div>
    </aside>
  );
}

function TabBtn({ label, active, onClick, count }: { label: string; active: boolean; onClick: () => void; count: number }) {
  return (
    <button
      onClick={onClick}
      className={`flex-1 rounded-lg px-2 py-1.5 text-[12px] font-medium transition ${
        active ? 'bg-black/[0.05] text-ink/80' : 'text-ink/45 hover:text-ink/70'
      }`}
    >
      {label} <span className="text-ink/35">{count}</span>
    </button>
  );
}

function Step({ label, active }: { label: string; active?: boolean }) {
  return <span className={`rounded px-1.5 py-0.5 ${active ? 'bg-accent/10 text-accent' : 'bg-black/5'}`}>{label}</span>;
}

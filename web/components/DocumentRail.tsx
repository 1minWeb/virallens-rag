'use client';

import { useRef, useState } from 'react';
import { Conversation, Doc } from '@/lib/api';
import { useDialog } from '@/lib/useDialog';
import { Icon } from './icons';
import { LogoTile } from './Logo';

export function DocumentRail({
  documents, uploading, activeDocId, onOpenDoc, onUpload, onDelete,
  conversations, activeConversationId, onNewChat, onOpenConversation, onRenameConversation, onDeleteConversation,
  userEmail, onLogout, mobileOpen = false, onCloseMobile,
}: {
  documents: Doc[];
  uploading: string | null;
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
  userEmail: string;
  onLogout: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}) {
  const initials = (userEmail[0] ?? 'u').toUpperCase();
  const handle = userEmail.split('@')[0];
  const inputRef = useRef<HTMLInputElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  // Focus-trap the drawer only while it's open as a mobile overlay.
  useDialog(mobileOpen, () => onCloseMobile?.(), asideRef);
  const [dragOver, setDragOver] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [tab, setTab] = useState<'docs' | 'chats'>('docs');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const active = documents.filter((d) => d.status === 'active');
  const superseded = documents.filter((d) => d.status === 'superseded');

  function pick(files: FileList | null) {
    if (!files || files.length === 0) return;
    onUpload(Array.from(files));
  }

  return (
    <>
      {/* mobile scrim */}
      <div onClick={onCloseMobile} className={`fixed inset-0 z-30 bg-black/40 backdrop-blur-sm transition-opacity md:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`} />
      <aside ref={asideRef} aria-label="Documents and chats" className={`glass fixed inset-y-0 left-0 z-40 flex w-[280px] shrink-0 flex-col border-r border-line/8 transition-transform duration-300 md:static md:translate-x-0 md:shadow-none ${mobileOpen ? 'translate-x-0 shadow-lift' : '-translate-x-full'}`}>
      <div className="flex items-center gap-2.5 px-3.5 pb-1 pt-3.5">
        <LogoTile size={28} radius={9} />
        <span className="font-display text-md font-bold leading-none tracking-tightest">Lens</span>
      </div>
      <div className="flex items-center gap-1 px-3 pb-2 pt-1">
        <TabBtn label="Documents" active={tab === 'docs'} onClick={() => setTab('docs')} count={active.length} />
        <TabBtn label="Chats" active={tab === 'chats'} onClick={() => setTab('chats')} count={conversations.length} />
        <button onClick={onCloseMobile} aria-label="Close menu" className="ml-0.5 rounded-lg p-2 text-muted hover:bg-line/6 hover:text-ink md:hidden"><Icon.X /></button>
      </div>

      {tab === 'docs' ? (
        <div className="flex-1 overflow-y-auto px-3">
          {active.length === 0 && !uploading && (
            <div className="mt-6 px-2 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent-ink"><Icon.Doc /></div>
              <p className="text-sm leading-relaxed text-muted">No documents yet.<br />Upload a PDF to start reading and asking.</p>
            </div>
          )}

          {uploading && (
            <div className="mb-2 overflow-hidden rounded-2xl border border-accent/20 bg-accent-soft/50 p-3">
              <div className="flex items-center gap-2 text-xs font-medium text-accent-ink">
                <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-pulse-ring rounded-full bg-accent" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>
                <span className="truncate">{uploading}</span>
              </div>
              <div className="mt-2 flex gap-1 text-2xs text-muted">
                <Step label="Reading" /> <Step label="Chunking" /> <Step label="Indexing" />
              </div>
            </div>
          )}

          {active.map((doc) => (
            <div key={doc.id}
              className={`group relative mb-1.5 flex items-start gap-2.5 rounded-2xl border p-3 transition hover:-translate-y-0.5 ${
                activeDocId === doc.id ? 'border-accent/40 bg-accent-soft/60 shadow-card' : 'border-line/8 bg-surface/60 hover:border-line/14 hover:shadow-card'
              }`}>
              <button onClick={() => onOpenDoc(doc)} aria-label={`Open ${doc.name}`} className="absolute inset-0 rounded-2xl" />
              <span className={`relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${activeDocId === doc.id ? 'bg-accent-grad text-white' : 'bg-accent-soft text-accent-ink'}`}><Icon.Doc width={15} height={15} /></span>
              <span className="relative min-w-0 flex-1 pointer-events-none">
                <span className="block truncate text-13 font-semibold text-ink">{doc.name}</span>
                <span className="mt-1 flex items-center gap-1.5 text-2xs text-muted">
                  <span className="pill pill-ok text-[10px]"><span className="h-1.5 w-1.5 rounded-full bg-ok" />ready</span>
                  <span>{doc.pages} pages</span>
                  {doc.version > 1 && <span className="rounded bg-accent-soft px-1.5 py-0.5 text-2xs font-semibold text-accent-ink">v{doc.version}</span>}
                </span>
              </span>
              <button type="button" onClick={(e) => { e.stopPropagation(); onDelete(doc); }} aria-label={`Delete ${doc.name}`}
                className="relative shrink-0 rounded-lg p-1.5 text-muted/80 opacity-0 transition hover:bg-danger-soft hover:text-danger focus:opacity-100 group-hover:opacity-100">
                <Icon.Trash />
              </button>
            </div>
          ))}

          {superseded.length > 0 && (
            <div className="mt-2">
              <button onClick={() => setShowHistory((v) => !v)} className="px-1 text-2xs font-medium text-muted hover:text-ink">
                {showHistory ? '▾' : '▸'} Version history ({superseded.length})
              </button>
              {showHistory && superseded.map((doc) => (
                <div key={doc.id} className="mb-1 ml-1 mt-1 rounded-xl border border-dashed border-line/12 px-3 py-2 opacity-60">
                  <p className="truncate text-xs">{doc.name}</p>
                  <p className="text-2xs text-muted">v{doc.version} · superseded · not used for answers</p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-3">
          <button onClick={onNewChat}
            className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-line/10 bg-surface/60 py-2.5 text-sm font-semibold text-ink/80 shadow-card transition hover:-translate-y-0.5 hover:border-accent/40 hover:text-accent">
            <Icon.Plus /> New chat
          </button>
          {conversations.length === 0 && <p className="px-2 py-2 text-xs leading-relaxed text-muted">No conversations yet. Ask a question to start one.</p>}
          {conversations.map((c) => (
            <div key={c.id} onClick={() => onOpenConversation(c.id)}
              className={`group mb-1 flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 transition ${
                activeConversationId === c.id ? 'border-accent/35 bg-accent-soft/55' : 'border-transparent hover:bg-line/5'
              }`}>
              <span className="shrink-0 text-muted/80"><Icon.Chat /></span>
              {renaming === c.id ? (
                <input autoFocus value={renameText} onClick={(e) => e.stopPropagation()} onChange={(e) => setRenameText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { onRenameConversation(c.id, renameText.trim() || c.title); setRenaming(null); } if (e.key === 'Escape') setRenaming(null); }}
                  onBlur={() => { onRenameConversation(c.id, renameText.trim() || c.title); setRenaming(null); }}
                  className="min-w-0 flex-1 rounded border border-accent/40 bg-surface px-1 py-0.5 text-sm outline-none" />
              ) : (
                <span className="min-w-0 flex-1 truncate text-sm text-ink/80">{c.title}</span>
              )}
              <button onClick={(e) => { e.stopPropagation(); setRenaming(c.id); setRenameText(c.title); }} title="Rename" aria-label="Rename conversation"
                className="shrink-0 rounded p-1 text-muted/75 opacity-0 hover:bg-line/6 hover:text-ink focus:opacity-100 group-hover:opacity-100"><Icon.Pencil /></button>
              <button onClick={(e) => { e.stopPropagation(); onDeleteConversation(c.id); }} title="Delete conversation" aria-label="Delete conversation"
                className="shrink-0 rounded p-1 text-muted/75 opacity-0 hover:bg-danger-soft hover:text-danger focus:opacity-100 group-hover:opacity-100"><Icon.Trash /></button>
            </div>
          ))}
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files); }}
        className={`m-3 cursor-pointer rounded-2xl border-2 border-dashed p-4 text-center transition ${
          dragOver ? 'border-accent bg-accent-soft/60 scale-[1.01]' : 'border-line/12 hover:border-accent/50 hover:bg-accent-soft/30'
        }`}
        onClick={() => inputRef.current?.click()}
      >
        <div className="mx-auto mb-1.5 flex h-9 w-9 items-center justify-center rounded-xl bg-accent-grad text-white shadow-accent-sm"><Icon.Upload /></div>
        <p className="text-sm font-semibold text-ink">Drop PDFs or browse</p>
        <p className="mt-0.5 text-2xs text-muted">Up to 100MB each · re-upload to replace</p>
        <input ref={inputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => pick(e.target.files)} />
      </div>

      {/* profile chip */}
      <div className="flex items-center gap-2.5 border-t border-line/8 px-3 py-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-grad text-xs font-bold text-white shadow-accent-sm">{initials}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-13 font-semibold text-ink">{handle}</span>
          <span className="block truncate text-2xs text-muted">{userEmail}</span>
        </span>
        <button onClick={onLogout} title="Sign out" aria-label="Sign out" className="shrink-0 rounded-lg p-1.5 text-muted transition hover:bg-line/6 hover:text-ink"><Icon.Logout /></button>
      </div>
      </aside>
    </>
  );
}

function TabBtn({ label, active, onClick, count }: { label: string; active: boolean; onClick: () => void; count: number }) {
  return (
    <button onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold transition ${
        active ? 'bg-surface text-ink shadow-card ring-1 ring-line/8' : 'text-muted hover:text-ink'
      }`}>
      {label} <span className={`rounded-md px-1.5 py-0.5 text-2xs ${active ? 'bg-accent-soft text-accent-ink' : 'bg-line/8 text-muted'}`}>{count}</span>
    </button>
  );
}

function Step({ label }: { label: string }) {
  return <span className="rounded-md bg-accent/10 px-1.5 py-0.5 text-accent-ink">{label}</span>;
}

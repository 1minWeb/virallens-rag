'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, askStream, Citation, Conversation, Doc, DownReason } from '@/lib/api';
import { useDialog } from '@/lib/useDialog';
import { DocumentRail } from '@/components/DocumentRail';
import { ChatPanel, Message } from '@/components/ChatPanel';
import { PdfViewer, JumpTarget } from '@/components/PdfViewer';
import { Icon } from '@/components/icons';

export default function Workspace() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [activeDoc, setActiveDoc] = useState<Doc | null>(null);
  const [jump, setJump] = useState<JumpTarget | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);

  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [confirmDoc, setConfirmDoc] = useState<Doc | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const jumpNonce = useRef(0);
  const modalRef = useRef<HTMLDivElement>(null);

  const reloadDocs = useCallback(async () => {
    const { documents } = await api.listDocuments();
    setDocs(documents);
    return documents;
  }, []);
  const reloadConversations = useCallback(async () => {
    const { conversations } = await api.listConversations();
    setConversations(conversations);
  }, []);

  useEffect(() => {
    api
      .me()
      .then(async ({ user }) => {
        setEmail(user.email);
        const documents = await reloadDocs();
        await reloadConversations();
        // Open the most recent document in the viewer by default.
        const firstActive = documents.find((d) => d.status === 'active');
        if (firstActive) setActiveDoc(firstActive);
      })
      .catch(() => router.replace('/login'));
  }, [router, reloadDocs, reloadConversations]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }

  // Accessible delete dialog: focus trap, Esc, outside-click, focus restore.
  useDialog(!!confirmDoc, () => setConfirmDoc(null), modalRef);

  async function handleUpload(files: File[]) {
    for (const file of files) {
      setUploading(file.name);
      try {
        const doc = await api.uploadDocument(file);
        const documents = await reloadDocs();
        setActiveDoc(documents.find((d) => d.id === doc.id) ?? doc);
        flash(`“${file.name.replace(/\.pdf$/i, '')}” is ready. Answers will use it.`);
      } catch (err: any) {
        flash(err.message || 'Upload failed.');
      } finally {
        setUploading(null);
      }
    }
  }

  async function handleDelete(doc: Doc) {
    setConfirmDoc(null);
    try {
      await api.deleteDocument(doc.id);
      const documents = await reloadDocs();
      if (activeDoc?.id === doc.id) setActiveDoc(documents.find((d) => d.status === 'active') ?? null);
      flash('Deleted. The file, its text, and its embeddings are gone for good.');
    } catch (err: any) {
      flash(err.message || 'Delete failed.');
    }
  }

  function handleNewChat() {
    setActiveConversationId(null);
    setMessages([]);
  }

  async function handleOpenConversation(id: string) {
    try {
      const { messages: stored } = await api.getMessages(id);
      setActiveConversationId(id);
      setRailOpen(false);
      setMessages(
        stored.map((m) => ({
          id: m.id,
          dbId: m.id,
          role: m.role,
          text: m.content,
          answered: m.answered,
          citations: m.citations,
        })),
      );
    } catch {
      flash('Could not open that conversation.');
    }
  }

  async function handleSend(question: string) {
    const uid = crypto.randomUUID();
    const aid = crypto.randomUUID();
    setMessages((m) => [
      ...m,
      { id: uid, role: 'user', text: question },
      { id: aid, role: 'assistant', text: '', streaming: true },
    ]);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const runStream = (convId: string | null) =>
      askStream(question, {
        conversationId: convId,
        signal: controller.signal,
        onMeta: ({ conversationId }) => {
          setActiveConversationId(conversationId);
          reloadConversations();
        },
        onToken: (tok) => {
          setMessages((m) => m.map((msg) => (msg.id === aid ? { ...msg, text: msg.text + tok } : msg)));
        },
      });
    try {
      let res;
      try {
        res = await runStream(activeConversationId);
      } catch (err: any) {
        // The active conversation was deleted or the server state reset → don't dead-end;
        // transparently start a fresh conversation and retry once.
        if (!controller.signal.aborted && /conversation not found/i.test(err?.message ?? '') && activeConversationId) {
          setActiveConversationId(null);
          setMessages((m) => m.map((msg) => (msg.id === aid ? { ...msg, text: '' } : msg)));
          res = await runStream(null);
        } else {
          throw err;
        }
      }
      setMessages((m) =>
        m.map((msg) =>
          msg.id === aid ? { ...msg, streaming: false, answered: res.answered, citations: res.citations, dbId: res.messageId } : msg,
        ),
      );
      reloadConversations();
    } catch (err: any) {
      if (controller.signal.aborted) {
        // Stopped by the user — keep whatever streamed so far, just end the stream.
        setMessages((m) => m.map((msg) => (msg.id === aid ? { ...msg, streaming: false, answered: true } : msg)));
      } else {
        setMessages((m) =>
          m.map((msg) => (msg.id === aid ? { ...msg, streaming: false, answered: true, text: `⚠️ ${err.message}` } : msg)),
        );
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleCitation(c: Citation) {
    const doc = docs.find((d) => d.id === c.documentId);
    if (doc) setActiveDoc(doc);
    jumpNonce.current += 1;
    setJump({ docId: c.documentId, page: c.page, quote: c.quote, nonce: jumpNonce.current });
    // On narrow screens the viewer pane is hidden — give the user the source inline.
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      flash(`Source: ${c.documentName} · page ${c.page} — widen the window to view it in the reader.`);
    }
  }

  async function handleFeedback(dbId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) {
    setMessages((m) => m.map((msg) => (msg.dbId === dbId ? { ...msg, feedback: rating } : msg)));
    try {
      await api.sendFeedback(dbId, rating, reason, comment);
    } catch {
      flash('Could not save feedback.');
    }
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    router.replace('/login');
  }

  if (!email) {
    return <div className="flex h-screen items-center justify-center text-sm text-ink/40">Loading…</div>;
  }

  const activeCount = docs.filter((d) => d.status === 'active').length;
  const scopeLabel = activeCount === 0 ? 'No documents yet' : `All your documents (${activeCount})`;

  return (
    <main className="flex h-screen overflow-hidden">
      <a href="#chat" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white">Skip to chat</a>
      <DocumentRail
        documents={docs}
        uploading={uploading}
        activeDocId={activeDoc?.id ?? null}
        userEmail={email}
        onLogout={handleLogout}
        mobileOpen={railOpen}
        onCloseMobile={() => setRailOpen(false)}
        onOpenDoc={(d) => { setActiveDoc(d); setRailOpen(false); }}
        onUpload={handleUpload}
        onDelete={(d) => setConfirmDoc(d)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onNewChat={handleNewChat}
        onOpenConversation={handleOpenConversation}
        onRenameConversation={(id, title) => api.renameConversation(id, title).then(reloadConversations).catch(() => {})}
        onDeleteConversation={(id) =>
          api.deleteConversation(id).then(() => {
            if (activeConversationId === id) handleNewChat();
            reloadConversations();
          }).catch(() => {})
        }
      />

      <div className="hidden min-w-0 flex-1 lg:flex">
        <PdfViewer doc={activeDoc} jump={jump} />
      </div>

      <ChatPanel
        messages={messages}
        busy={busy}
        hasDocs={activeCount > 0}
        scopeLabel={scopeLabel}
        stats={{
          documents: activeCount,
          pages: docs.filter((d) => d.status === 'active').reduce((s, d) => s + (d.pages || 0), 0),
          conversations: conversations.length,
        }}
        onSend={handleSend}
        onStop={handleStop}
        onCitation={handleCitation}
        onFeedback={handleFeedback}
        onOpenRail={() => setRailOpen(true)}
      />

      {confirmDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setConfirmDoc(null)}>
          <div ref={modalRef} role="dialog" aria-modal="true" aria-label={`Delete ${confirmDoc.name}`} className="w-full max-w-sm animate-scale-in rounded-2xl border border-line/10 bg-elevated p-6 shadow-lift" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-danger-soft text-danger"><Icon.Trash /></div>
            <h3 className="text-md font-semibold">Delete “{confirmDoc.name}”?</h3>
            <p className="mt-2 text-13 leading-relaxed text-muted">
              This permanently removes the file, its extracted text, and its embeddings. It can’t be undone, and answers will no longer use it.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setConfirmDoc(null)} className="rounded-xl px-3.5 py-2 text-13 font-medium text-muted hover:bg-line/6">Cancel</button>
              <button onClick={() => handleDelete(confirmDoc)} className="rounded-xl bg-danger px-3.5 py-2 text-13 font-semibold text-white shadow-lift transition hover:brightness-110 active:scale-95">Delete permanently</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" aria-live="polite" className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 animate-fade-up items-center gap-2 rounded-full border border-line/10 bg-elevated px-4 py-2.5 text-sm font-medium text-ink shadow-lift">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />{toast}
        </div>
      )}
    </main>
  );
}

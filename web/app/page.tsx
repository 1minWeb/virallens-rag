'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, askStream, Citation, Doc } from '@/lib/api';
import { DocumentRail } from '@/components/DocumentRail';
import { ChatPanel, Message } from '@/components/ChatPanel';
import { SourcePanel } from '@/components/SourcePanel';

export default function Workspace() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [activeRef, setActiveRef] = useState<number | null>(null);
  const [confirmDoc, setConfirmDoc] = useState<Doc | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const reloadDocs = useCallback(async () => {
    const { documents } = await api.listDocuments();
    setDocs(documents);
  }, []);

  useEffect(() => {
    api
      .me()
      .then(({ user }) => { setEmail(user.email); reloadDocs(); })
      .catch(() => router.replace('/login'));
  }, [router, reloadDocs]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }

  async function handleUpload(file: File) {
    setUploading(file.name);
    try {
      await api.uploadDocument(file);
      await reloadDocs();
      flash(`“${file.name.replace(/\.pdf$/i, '')}” is ready. Answers will use it.`);
    } catch (err: any) {
      flash(err.message || 'Upload failed.');
    } finally {
      setUploading(null);
    }
  }

  async function handleDelete(doc: Doc) {
    setConfirmDoc(null);
    try {
      await api.deleteDocument(doc.id);
      await reloadDocs();
      flash('Deleted. The file, its text, and its embeddings are gone for good.');
    } catch (err: any) {
      flash(err.message || 'Delete failed.');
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
    setActiveRef(null);
    try {
      const { answered, citations: cites } = await askStream(question, (tok) => {
        setMessages((m) => m.map((msg) => (msg.id === aid ? { ...msg, text: msg.text + tok } : msg)));
      });
      setMessages((m) =>
        m.map((msg) => (msg.id === aid ? { ...msg, streaming: false, answered, citations: cites } : msg)),
      );
      setCitations(answered ? cites : []);
    } catch (err: any) {
      setMessages((m) =>
        m.map((msg) => (msg.id === aid ? { ...msg, streaming: false, answered: true, text: `⚠️ ${err.message}` } : msg)),
      );
    } finally {
      setBusy(false);
    }
  }

  function handleCitationClick(ref: number) {
    setActiveRef(null);
    // restart the pulse animation even if the same chip is clicked again
    requestAnimationFrame(() => setActiveRef(ref));
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    router.replace('/login');
  }

  if (!email) {
    return <div className="flex h-screen items-center justify-center text-sm text-ink/40">Loading…</div>;
  }

  return (
    <main className="flex h-screen overflow-hidden">
      <DocumentRail documents={docs} uploading={uploading} onUpload={handleUpload} onDelete={(d) => setConfirmDoc(d)} />
      <ChatPanel
        messages={messages}
        busy={busy}
        hasDocs={docs.some((d) => d.status === 'active')}
        userEmail={email}
        onSend={handleSend}
        onLogout={handleLogout}
        onCitationClick={handleCitationClick}
      />
      <SourcePanel citations={citations} activeRef={activeRef} />

      {confirmDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setConfirmDoc(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[15px] font-semibold">Delete “{confirmDoc.name}”?</h3>
            <p className="mt-2 text-[13px] leading-relaxed text-ink/60">
              This permanently removes the file, its extracted text, and its embeddings. It can’t be undone, and answers will no longer use it.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setConfirmDoc(null)} className="rounded-lg px-3.5 py-2 text-[13px] font-medium text-ink/60 hover:bg-black/5">Cancel</button>
              <button onClick={() => handleDelete(confirmDoc)} className="rounded-lg bg-red-500 px-3.5 py-2 text-[13px] font-medium text-white hover:bg-red-600">Delete permanently</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 animate-fade-up rounded-full bg-ink px-4 py-2 text-[12.5px] text-white shadow-lg">
          {toast}
        </div>
      )}
    </main>
  );
}

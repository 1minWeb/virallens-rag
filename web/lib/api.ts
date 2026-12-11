// Tiny typed API client. Same-origin (/api/* is proxied to the backend), cookie
// auth, and the custom header the backend's CSRF guard requires.

export interface Doc {
  id: string;
  name: string;
  version: number;
  status: 'ingesting' | 'active' | 'superseded';
  pages: number;
  bytes: number;
  created_at: number;
}

export interface Citation {
  ref: number;
  documentId: string;
  documentName: string;
  page: number;
  quote: string;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
}

export interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  answered: boolean;
  citations: Citation[];
  created_at: number;
}

export interface AnswerModelInfo {
  id: string;
  label: string;
  model: string;
  available: boolean;
  active: boolean;
}

export type DownReason =
  | 'wrong-answer'
  | 'wrong-or-missing-citation'
  | 'incomplete'
  | 'not-in-doc-but-should-be'
  | 'too-long-or-short'
  | 'slow'
  | 'other';

const HEADERS = { 'X-Requested-With': 'fetch' };

async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: { ...HEADERS, ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any).error || 'Request failed');
  return body as T;
}

export const api = {
  signup: (email: string, password: string) =>
    jsonFetch<{ user: { id: string; email: string } }>('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
  login: (email: string, password: string) =>
    jsonFetch<{ user: { id: string; email: string } }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
  logout: () => jsonFetch('/api/auth/logout', { method: 'POST' }),
  me: () => jsonFetch<{ user: { id: string; email: string } }>('/api/auth/me'),
  listModels: () => jsonFetch<{ embedding: string; answerModels: AnswerModelInfo[] }>('/api/models'),
  setModel: (id: string) =>
    jsonFetch<{ answerModels: AnswerModelInfo[] }>('/api/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }),

  listDocuments: () => jsonFetch<{ documents: Doc[] }>('/api/documents'),
  deleteDocument: (id: string) =>
    jsonFetch<{ ok: true }>(`/api/documents/${id}`, { method: 'DELETE' }),
  documentFileUrl: (id: string) => `/api/documents/${id}/content`,

  async uploadDocument(file: File): Promise<Doc> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/documents', {
      method: 'POST',
      credentials: 'include',
      headers: HEADERS, // don't set Content-Type; browser sets multipart boundary
      body: fd,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((body as any).error || 'Upload failed');
    return (body as any).document as Doc;
  },

  // --- conversation history (M-07 / FR-40) ---
  listConversations: () => jsonFetch<{ conversations: Conversation[] }>('/api/conversations'),
  getMessages: (id: string) =>
    jsonFetch<{ conversation: Conversation; messages: StoredMessage[] }>(
      `/api/conversations/${id}/messages`,
    ),
  renameConversation: (id: string, title: string) =>
    jsonFetch<{ ok: true }>(`/api/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (id: string) =>
    jsonFetch<{ ok: true }>(`/api/conversations/${id}`, { method: 'DELETE' }),

  // --- answer feedback (M-17 / FB-01/02) ---
  sendFeedback: (messageId: string, rating: 'up' | 'down', reason?: DownReason, comment?: string) =>
    jsonFetch<{ ok: true }>(`/api/conversations/messages/${messageId}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, reason, comment }),
    }),
};

export interface AskResult {
  answered: boolean;
  citations: Citation[];
  messageId?: string;
  conversationId?: string;
}

/**
 * Stream a chat answer. Calls onToken for each fragment and onMeta once the
 * conversation id is known (so a new conversation shows immediately). Resolves with
 * the final answered-flag + citations + persisted ids. Pass an AbortSignal to Stop.
 */
export async function askStream(
  question: string,
  opts: {
    conversationId?: string | null;
    signal?: AbortSignal;
    onToken: (text: string) => void;
    onMeta?: (meta: { conversationId: string; conversationTitle: string }) => void;
  },
): Promise<AskResult> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, conversationId: opts.conversationId ?? undefined }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any).error || 'Chat failed');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const result: AskResult = { answered: false, citations: [] };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const line = frame.trim();
      if (!line.startsWith('data:')) continue;
      const evt = JSON.parse(line.slice(5).trim());
      if (evt.type === 'token') opts.onToken(evt.text);
      else if (evt.type === 'meta') opts.onMeta?.({ conversationId: evt.conversationId, conversationTitle: evt.conversationTitle });
      else if (evt.type === 'done')
        Object.assign(result, {
          answered: evt.answered,
          citations: evt.citations,
          messageId: evt.messageId,
          conversationId: evt.conversationId,
        });
      else if (evt.type === 'error') throw new Error(evt.error);
    }
  }
  return result;
}

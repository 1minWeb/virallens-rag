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

  listDocuments: () => jsonFetch<{ documents: Doc[] }>('/api/documents'),
  deleteDocument: (id: string) =>
    jsonFetch<{ ok: true }>(`/api/documents/${id}`, { method: 'DELETE' }),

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
};

/**
 * Stream a chat answer. Calls onToken for each text fragment and resolves with the
 * final answered-flag + citations once the `done` event arrives.
 */
export async function askStream(
  question: string,
  onToken: (text: string) => void,
): Promise<{ answered: boolean; citations: Citation[] }> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any).error || 'Chat failed');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = { answered: false, citations: [] as Citation[] };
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
      if (evt.type === 'token') onToken(evt.text);
      else if (evt.type === 'done') result = { answered: evt.answered, citations: evt.citations };
      else if (evt.type === 'error') throw new Error(evt.error);
    }
  }
  return result;
}

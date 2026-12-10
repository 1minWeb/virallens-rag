'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'signup') await api.signup(email, password);
      else await api.login(email, password);
      router.push('/');
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden p-6">
      {/* ambient aurora */}
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[42rem] w-[42rem] -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-52 right-10 h-[32rem] w-[32rem] rounded-full bg-accent-2/20 blur-[120px]" />

      <div className="relative w-full max-w-[400px] animate-scale-in">
        <div className="mb-9 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-grad text-white shadow-[0_8px_24px_-6px_rgb(var(--accent)/0.7)] ring-1 ring-white/20">
            <LensMark />
          </div>
          <h1 className="font-display text-display font-bold tracking-tightest">Lens</h1>
          <p className="mx-auto mt-1.5 max-w-[20rem] text-13 leading-relaxed text-muted">
            Chat with your documents — with a <span className="text-ink/80">source for every answer.</span>
          </p>
        </div>

        <form onSubmit={submit} className="card rounded-2xl p-6 shadow-lift">
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-canvas/80 p-1 text-13 font-medium ring-1 ring-line/5">
            {(['login', 'signup'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setMode(m); setError(''); }}
                className={`rounded-lg px-3 py-2 transition ${
                  mode === m ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'
                }`}
              >
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Email</label>
          <input
            type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="ring-focus mb-4 w-full rounded-xl border border-line/10 bg-canvas/50 px-3.5 py-2.5 text-base outline-none transition placeholder:text-muted/60"
          />
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Password</label>
          <input
            type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'}
            className="ring-focus mb-5 w-full rounded-xl border border-line/10 bg-canvas/50 px-3.5 py-2.5 text-base outline-none transition placeholder:text-muted/60"
          />

          {error && (
            <p className="mb-4 flex items-center gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger ring-1 ring-danger/20">
              <span>⚠</span>{error}
            </p>
          )}

          <button disabled={busy} className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-semibold">
            {busy ? (
              <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Please wait…</>
            ) : (
              <>{mode === 'login' ? 'Sign in' : 'Create account'}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </>
            )}
          </button>
        </form>

        <p className="mx-auto mt-5 flex max-w-[22rem] items-center justify-center gap-1.5 text-center text-xs leading-relaxed text-muted">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
          Private to you. Answers never leave your documents.
        </p>
      </div>
    </main>
  );
}

function LensMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 L21 21" />
    </svg>
  );
}

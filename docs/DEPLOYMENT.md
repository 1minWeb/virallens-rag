# Deployment & Setup Guide

How to run **Lens** locally, configure an AI provider (including **free** options), and
deploy it publicly. For what the app is and how it works internally, see the
[README](../README.md).

---

## 1. Quick start

### Docker (one command)

```bash
docker compose up --build
# open http://localhost:3000
```

With no configuration this boots the zero-key **mock** provider so the whole app works
offline. To get real answers, add a provider key (section 3) to `server/.env` and restart.

### Local dev (Node 20+)

```bash
npm run setup        # install server + web deps
cp server/.env.example server/.env   # then edit it (section 3)
npm run dev          # Express :4000 + Next :3000
# open http://localhost:3000
```

---

## 2. First run

1. Open `http://localhost:3000` → **Create account** (email + password, ≥ 8 chars).
2. **Drop a PDF** on the left (or click to browse). It's parsed, chunked, and embedded.
3. **Ask a question** in the chat. Every answer is grounded in your files and cited — click a
   citation to scroll the viewer to the exact source page and highlight the passage.
4. Use the **model switcher** in the chat header to choose who writes the answer.

---

## 3. AI providers (pick one — two are free)

Two things are configured separately:

- **`EMBED_PROVIDER`** — the embedding model used for retrieval. **Fixed for a database's
  lifetime** (vectors from different models can't be compared; changing it means re-uploading
  your documents).
- **`ANSWER_MODEL`** — the default model that writes answers. **Switchable live** in the UI
  (answers never touch stored vectors), so you can compare models without re-indexing.

Set these in `server/.env` (Docker reads the same file). Any provider whose key is missing is
simply unavailable in the switcher; if the selected one has no key, the app falls back to mock.

### Option A — Ollama (free, local, offline) — recommended default

Runs open models on your own machine; no account, no key, no data leaves the box.

```bash
# 1. Install from https://ollama.com, then:
ollama serve                 # start the daemon
ollama pull qwen2.5:7b       # answer model (~4.7 GB)
ollama pull nomic-embed-text # embedding model (~0.3 GB)
```

```ini
# server/.env
EMBED_PROVIDER=ollama
ANSWER_MODEL=ollama
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_CHAT_MODEL=qwen2.5:7b
OLLAMA_EMBED_MODEL=nomic-embed-text
```

### Option B — Google Gemini (free tier, hosted)

Free API key from <https://aistudio.google.com/apikey> (no card for the free tier). Gemini has
no embeddings on its OpenAI-compatible endpoint, so pair it with Ollama (or OpenAI) for
embeddings — or just use Ollama embeddings:

```ini
EMBED_PROVIDER=ollama        # embeddings (or openai)
ANSWER_MODEL=gemini
GEMINI_API_KEY=AIza...
GEMINI_CHAT_MODEL=gemini-flash-latest
```

> Note: `gemini-flash-latest` is a *thinking* model and the free tier can be slow (tens of
> seconds) and occasionally rate-limited (handled with retries). Use Ollama for snappy answers.

### Option C — OpenAI (paid) — real embeddings **and** chat

```ini
EMBED_PROVIDER=openai
ANSWER_MODEL=openai
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
EMBEDDING_MODEL=text-embedding-3-small
CHAT_MODEL=gpt-4o-mini
```

Works with any OpenAI-compatible endpoint (vLLM, LiteLLM, Together, etc.) via `OPENAI_BASE_URL`.

### Option D — Anthropic / Claude (paid) — answers only

Needs account credit (the API is pre-paid). Anthropic has no embeddings API, so pair with
Ollama or OpenAI embeddings:

```ini
EMBED_PROVIDER=ollama        # or openai
ANSWER_MODEL=anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-opus-4-8
```

### Option E — Mock (zero-key)

Leave everything unset (or `EMBED_PROVIDER=mock`). Deterministic fake embeddings + an
extractive answerer — the whole app runs end-to-end for local dev / CI, but it is **not**
answer-grade (it returns the most relevant chunk verbatim, it does not synthesise).

---

## 4. Environment variable reference

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Backend port |
| `WEB_ORIGIN` | `http://localhost:3000` | Allowed CORS origin(s), comma-separated. **Set to your real domain in prod.** |
| `JWT_SECRET` | *random per boot* | Signs auth cookies. **Set a long random value in prod** or sessions reset on restart. A known placeholder is rejected at boot. |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS (adds `Secure` to the auth cookie). |
| `DB_PATH` | `./data/app.db` | SQLite file location |
| `FILES_DIR` | `./data/files` | Where uploaded PDFs are stored (named by UUID) |
| `WRITE_RATE_LIMIT` | `40` | Per-IP writes/minute |
| `EMBED_PROVIDER` | auto→`mock` | `ollama` \| `openai` \| `gemini` \| `mock` (fixed per DB) |
| `ANSWER_MODEL` | first with a key | Default answer model: `ollama` \| `gemini` \| `openai` \| `anthropic` \| `mock` |
| `OLLAMA_BASE_URL` / `OLLAMA_CHAT_MODEL` / `OLLAMA_EMBED_MODEL` | see §3A | Ollama config |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `EMBEDDING_MODEL` / `CHAT_MODEL` | — | OpenAI config |
| `GEMINI_API_KEY` / `GEMINI_CHAT_MODEL` | — | Gemini config |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | — | Anthropic config |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Canonical site URL for SEO (OG/sitemap/robots) — set to your domain |
| `MOCK_ABS_FLOOR` / `ABS_FLOOR` | `0.12` / `0.3` | Retrieval similarity floor (tuning) |

---

## 5. Public deployment

The app is two services (Express API + Next.js web) sharing `server/.env`, with SQLite + an
uploads directory on disk. To put it on the internet safely:

**Required before going public**

1. **`JWT_SECRET`** — set a long random value: `openssl rand -hex 32`. Without it, sessions
   reset on every restart (and a weak placeholder is refused at boot).
2. **TLS** — terminate HTTPS at a reverse proxy (Caddy, Nginx, a platform load balancer) in
   front of the web service, then set `COOKIE_SECURE=true` and `WEB_ORIGIN=https://your.domain`.
3. **`NEXT_PUBLIC_SITE_URL=https://your.domain`** — so canonical/OG/sitemap URLs are correct.
4. **Persistence** — mount a volume for the SQLite DB + uploads so data survives restarts (the
   Docker compose file already declares a `lens-data` volume; keep/point it at durable storage).
5. **Backups** — snapshot the data volume (`app.db` + `files/`) on a schedule.

**Docker (prod-ish)**

```bash
cat > server/.env <<'EOF'
JWT_SECRET=<openssl rand -hex 32>
COOKIE_SECURE=true
WEB_ORIGIN=https://your.domain
NEXT_PUBLIC_SITE_URL=https://your.domain
EMBED_PROVIDER=openai
ANSWER_MODEL=openai
OPENAI_API_KEY=sk-...
EOF
docker compose up --build -d
```

Put your proxy in front of port 3000 (the web service proxies `/api/*` to the API).

**Example Caddy reverse proxy**

```
your.domain {
    reverse_proxy localhost:3000
}
```

**Notes & limits**

- **SQLite is single-node.** Great for one box / modest load; for multi-instance scale, move
  to Postgres + pgvector (the repository + `ai.ts` interfaces are the seams to swap) and put
  uploads on object storage.
- **Keys stay server-side.** The browser never sees a provider key; it only picks a model id.
- **Ollama in the cloud** needs a GPU box; for serverless/small instances prefer a hosted
  provider (Gemini free tier, OpenAI, Anthropic).
- Uploads are capped at **100 MB / 1000 pages**; writes are rate-limited per IP.

---

## 6. Security checklist (public)

- [ ] `JWT_SECRET` set to a strong random value
- [ ] HTTPS + `COOKIE_SECURE=true` + `WEB_ORIGIN` locked to your domain
- [ ] Provider keys in `server/.env` (git-ignored) or your platform's secret store — never committed
- [ ] Data volume backed up; `files/` + `app.db` persisted
- [ ] `WRITE_RATE_LIMIT` tuned for your traffic
- [ ] Only expose the web port through the proxy; keep `:4000` internal

Built-in protections (no config needed): per-user tenant isolation (404-not-403), bcrypt +
constant-time login, magic-byte upload validation, SSRF-safe UUID file storage, CSRF header
guard, parameterized queries, grounded-or-refuse answering with server-derived citations.
See `docs/traceability.md` for the full security posture and what's deferred.

---

## 7. Verify a deployment

```bash
curl -s https://your.domain/api/health      # {"ok":true,"aiProvider":"...","answerModel":"..."}
# with the API reachable:
npm run eval     # 7/7 security + grounding checks
npm run review   # scored RAG scenarios (needs a real embedding provider for the full set)
```

---

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| Boots on `mock` unexpectedly | The selected provider's key is missing — check `server/.env`; the server logs which fallback it took. |
| Answers "I couldn't find this…" on obvious questions | Low retrieval recall for that embedder; try a stronger embedding model, or raise recall (lower `ABS_FLOOR`). |
| Gemini answers are slow / 503 | Free-tier thinking model + rate limits (retried automatically). Switch to Ollama for speed. |
| Sessions drop on restart | Set a persistent `JWT_SECRET`. |
| PDF won't display | Scanned/image-only PDFs have no text layer (OCR is not enabled) — you'll get a clear message. |
| Switched embedding provider, retrieval broke | Embeddings are fixed per DB — re-upload documents after changing `EMBED_PROVIDER`. |

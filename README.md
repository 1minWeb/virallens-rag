# Lens — chat with your documents

Upload your PDFs, **read them in an in-app viewer**, and ask questions in plain language.
Every answer is **grounded in your documents and cited** — and **clicking a citation jumps
the viewer to the source page and highlights the passage**. If the answer isn't in your
files, Lens says so instead of guessing. Multi-user and private per account, with
**conversation history**, **per-answer feedback**, document versioning, and real deletes.

Built for the ViralLens take-home and extended toward the DocQ requirements
(`docs/traceability.md` grades every requirement honestly; `docs/adr/` records the
load-bearing decisions). TypeScript throughout — Next.js + Tailwind front end, Express
back end.

Workspace: **library · PDF viewer · chat**, three panes side by side.

---

## Run it

### Option A — one command (Docker)

```bash
docker compose up --build
# open http://localhost:3000
```

That's it. With **no API key** it runs a deterministic *mock* AI provider, so the whole app
works offline — upload, retrieve, cite, version, delete. For **real answers**, pick any of
these (all configured in `server/.env`, and the **answer model is switchable live from the
chat header**):

| Provider | Cost | Set in `server/.env` |
|---|---|---|
| **Ollama** (local, offline) | free | `EMBED_PROVIDER=ollama`, `ANSWER_MODEL=ollama` (run `ollama serve`; `ollama pull qwen2.5:7b nomic-embed-text`) |
| **Google Gemini** | free tier | `GEMINI_API_KEY=…` |
| **OpenAI** | paid | `OPENAI_API_KEY=sk-…` |
| **Anthropic / Claude** | paid | `ANTHROPIC_API_KEY=sk-ant-…` |

Embeddings are fixed for a database's lifetime (`EMBED_PROVIDER`); the **answer** model is
chosen per request from the in-app switcher. See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**
for the full env reference, provider setup, and public-deployment guide.

### Option B — local dev (Node 20+)

```bash
npm run setup        # installs server + web deps
npm run dev          # starts Express (:4000) and Next (:3000) together
# open http://localhost:3000
```

Set `OPENAI_API_KEY` in `server/.env` (copy from `server/.env.example`) for real answers;
without it the server falls back to the mock provider and tells you so on boot.

### Run the tests

```bash
npm run fixtures     # generate sample PDFs (first time only)
# start the server, then:
npm run eval         # security + retrieval/grounding checks; non-zero exit on failure
```

---

## How it works

```
Next.js (web)  ──/api proxy──▶  Express (server)  ──▶  SQLite (app.db)
  library · viewer · chat         auth · ingest · RAG        users · documents · chunks(+embeddings) · FTS5
  (PDF.js, click-to-highlight)    conversations · feedback   conversations · messages · feedback
                                      │
                                      └─▶ AI provider (Ollama | Gemini | OpenAI | Claude | mock)   embeddings + chat
```

**Viewer.** The original PDF is stored on upload and rendered in-app with PDF.js —
**continuous (infinite) scroll** that is *virtualized* (each page is rendered only while near
the viewport, so a 1,000-page file scrolls smoothly), plus zoom, in-document search, and
selectable text. A citation carries its document + page + quote; clicking it scrolls to that
page and highlights the supporting passage — the answer and its proof sit side by side. (See
ADR-0002 for the virtualized-scroll + base64-JSON file delivery choices.)

**Ingestion.** Upload → parse the PDF page by page (reconstructing line/row layout from text
positions) → chunk *within each page* (~500 tokens, ~80 overlap, never crossing a page) →
embed each chunk → store. A chunk maps to exactly one page, which is what makes citations
and version boundaries clean.

**Retrieval is hybrid.** For each question we run **vector** search (cosine over the user's
active chunks) *and* **keyword** search (SQLite FTS5 / BM25), then fuse with Reciprocal Rank
Fusion. Dense embeddings miss exact tokens — clause numbers, dollar amounts, defined terms —
which are exactly what's in contracts and tables; BM25 catches those.

**Grounding is enforced, not requested.**
- A **similarity floor**: if the best chunk isn't similar enough, we short-circuit to
  "I couldn't find this in your documents" *before* calling the LLM. A prompt that says
  "say you don't know" isn't enough on its own — cosine always returns *something*.
- The model answers in strict JSON and cites sources by index. **The server resolves those
  indices to the real document + page from its own data** — citations are never taken from
  the model's free text (it will fabricate page numbers).
- A deterministic self-check drops any "answered" response that cites nothing, or whose cited
  quote isn't actually in the cited chunk. If nothing survives, we refuse.

The UI only ever renders a *validated* answer or an honest refusal — never an ungrounded draft.

**Privacy / multi-tenancy.** Every document and chunk is owned by a user. All data access
goes through a repository layer that takes `userId` as a mandatory argument, so the tenant
filter can't be forgotten. By-id access is always `WHERE id = ? AND user_id = ?` and returns
404 (not 403) on a miss, so document ids can't be probed.

**Versioning.** Re-uploading a file supersedes the previous version in a single transaction,
and the new version only goes *active* after all its chunks are committed. A partial unique
index makes "one active version per (user, name)" a database invariant — a half-finished or
concurrent upload can't leave two active versions, so answers never come from the old one.

**Hard delete.** Deleting a document removes the document, its chunks, and its embeddings in
one transaction (`ON DELETE CASCADE`, with `foreign_keys = ON`). Nothing is retrievable
afterwards — the eval asserts this.

---

## Decisions & trade-offs

- **SQLite + in-process cosine, not Postgres/pgvector.** It gives a true one-command run with
  zero external services, and it's plenty for take-home scale. The vector store sits behind an
  interface and the data layer is tenant-scoped, so the migration to pgvector is a contained
  change (swap the store, move three tables) — documented, not built.
- **A built-in mock AI provider.** So graders can run and judge the product immediately without
  a key, and so the eval runs in CI. It's extractive and deterministic — not answer-grade, and
  it says so.
- **Chunk never crosses a page.** Slightly more chunks, but citations resolve to a single page
  deterministically and version boundaries stay clean. Worth it.
- **Validate-then-stream.** We compute and self-check the answer, *then* stream it to the UI.
  We give up first-token latency to guarantee an ungrounded answer is never shown — the right
  trade for "a wrong answer is worse than no answer."
- **Page-level citations, not bbox highlights.** The source panel shows the exact supporting
  passage with its page. A pixel-accurate highlight over the rendered PDF is the obvious next
  step; page-level is honest and shippable in the time box.

## What I chose **not** to build (and why)

- **OCR for scanned PDFs** — out of scope for the time box; scanned uploads get a clear
  "no selectable text found" message instead of a silent bad answer.
- **Team sharing / collaboration** — fights the strict per-user privacy requirement.
- **Multi-format (Word, PPT, URLs)** — the stated hard case is PDFs-with-tables; nail that.
- **A reranker + LLM faithfulness-grader second pass** — designed (see `CLAUDE.md`) but gated
  off; hybrid + similarity-floor + deterministic self-check clears the bar for v1. This is the
  first quality upgrade.
- **Background ingestion queue** — fine synchronously at this scale; the seam (ingest into an
  inactive version, flip when done) is already in place for it.

## Biggest risks (what I'd watch in production)

1. **A silent cross-tenant leak** from a forgotten filter or IDOR — mitigated by the
   tenant-scoped repository, 404-not-403, UUID ids, and a standing isolation test, but it stays
   the thing to guard hardest.
2. **Confident hallucination** despite grounding — mitigated by the similarity floor,
   server-derived citations, and the self-check; the LLM faithfulness pass is the next defense.
3. **Table-heavy PDFs** retrieved/answered imprecisely — plain text extraction flattens complex
   tables; layout-aware parsing + repeating table headers per chunk is the first upgrade.
4. **Scale ceiling** of in-process cosine (it scans a user's chunks per query and blocks the
   event loop) — fine now, pgvector when a tenant's corpus grows.
5. **Cost / abuse** on uploads and chat — mitigated by size/page caps and rate limits; a real
   deployment wants per-tenant quotas.

---

## Project layout

```
server/   Express + TypeScript API (auth, ingest, hybrid RAG, grounded cited answers)
web/      Next.js + Tailwind UI (3-pane workspace: documents · chat · sources)
eval/     security + retrieval/grounding harness + sample PDF fixtures
CLAUDE.md how AI was used to build this, including one place it was wrong
```

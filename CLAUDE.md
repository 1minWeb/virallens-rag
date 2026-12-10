# AI setup & working notes (ViralLens take-home)

This project was built with AI assistance (Claude / Claude Code), as the brief expects. This file
is both the working guide for the AI and the honest record of how AI was used — including where it
was wrong.

## Product rules the AI must honor (non-negotiable)
- **Grounding over fluency.** The assistant answers ONLY from retrieved chunks. If the context does
  not contain the answer, it must say it cannot find it in the documents. Never invent facts.
- **Always cite.** Every answer returns the source chunks it used (document, page, snippet).
- **Isolation.** Every DB read/write and every retrieval is scoped by the authenticated `userId`.
  There is no code path that returns another user's chunks.
- **Versioning.** Re-uploading a document name supersedes the previous version; only `active`
  versions are retrieved.
- **Hard delete.** Deleting a document deletes its chunks and embeddings in the same transaction.
- **No secrets in the repo.** API keys come from env (`.env`, which is git-ignored). `.env.example`
  documents the shape.

## Architecture (decided with AI, owned by me)
- Monorepo: `server/` (Express + TS) and `web/` (Next.js + Tailwind + TS).
- Storage: SQLite (better-sqlite3) — zero external infra, supports a true one-command start.
- Vector store: embeddings stored in SQLite; cosine similarity computed in-process, filtered by
  user + active document. Fine at take-home scale; the retrieval interface is swappable for pgvector.
- AI providers are behind one interface (`server/src/ai.ts`); default OpenAI, overridable by env.

## How AI was used
Three independent AI agents produced the initial research before any code: a competitor/UX
pass (which set the three-pane, click-to-highlight citation design), an architecture + security
review (which flagged the tenant-filter/IDOR risk and the versioning race), and a RAG/eval pass
(which gave the chunking params, the grounded system prompt, and the eval cases). I synthesised
those into the build rather than taking any one wholesale — e.g. I kept SQLite over the RAG
pass's assumed pgvector for a true one-command run, and adapted its hybrid design to FTS5.

## Where the AI was wrong (and how I caught it)
Two concrete misses, both in the zero-key **mock** provider, both caught by *running the thing*
rather than by reading the code:

1. **Inconsistent "answered" + refusal text.** The first mock answer-extractor split the context
   on `/\n(?=\[\d+\])/` and took element `[0]` — which is the empty string *before* the first
   `[1]` marker. So it returned the refusal sentence while the pipeline still reported
   `answered: true` with a valid citation. It looked fine in code review; the first end-to-end
   smoke test (`curl` upload → ask) surfaced the contradiction immediately. Fix: match the body
   *after* `[1]`, and make the refusal sentence authoritative (`answer === REFUSAL ⇒ answered:false`).

2. **Over-answering out-of-scope questions.** In the browser, "Who won the 2022 World Cup?"
   returned the late-payment-penalty answer. The mock's bag-of-words cosine was counting shared
   *stopwords*, so an unrelated question still scored above the similarity floor. Caught by
   deliberately asking an out-of-scope question in the UI. Fix: drop stopwords from the mock
   embedding so cosine reflects content overlap, and raise the mock floor — now the out-of-scope
   question correctly refuses (the eval's `REFUSE1` case locks this in).

Two more surfaced while extending the app toward the DocQ spec (both, again, only by
*running it*):

3. **Flaky ingestion from a cold start.** After adding the viewer, the eval started
   failing intermittently — the *first* `pdf-parse` call in a fresh process throws
   (pdf.js lazy worker init), which cascaded into failed uploads and refusals. It looked
   like a retrieval regression; it was a cold-start race the earlier "7/7" had dodged on a
   warm run. Fix: an extraction retry with back-off plus a boot-time warm-up
   (`extractPages` / `warmupExtractor`) — which also partially satisfies AI-09's retry
   requirement. The eval is now deterministic across repeated runs.

4. **The viewer couldn't load the PDF — but the server was fine.** The viewer showed
   "could not be displayed" while the file endpoint returned 200 to every server-side
   client. The sandboxed browser host was 403-ing the request purely because the URL ended
   in `/file` (a download-looking path), regardless of content type. Fix: serve the bytes
   as base64-in-JSON from `…/content` and hand them to PDF.js as `data` (ADR-0002). The
   lesson: when the client fails but the server passes every test, suspect the *transport/
   host*, not the handler — and reproduce from the exact client context.

The lesson I took: the grounding/refusal path — and ingestion, and transport — are exactly
where plausible-looking code hides behaviour bugs, so they get end-to-end tests and an eval
gate (and a live browser pass), not just a read-through. See `docs/test-rounds/round-1.md`.

## Prompts that matter
- The RAG system prompt lives in `server/src/rag.ts` (`SYSTEM_PROMPT`). It is the single most
  important artifact for answer quality and is intentionally strict about refusing ungrounded answers.

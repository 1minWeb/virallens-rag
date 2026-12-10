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

## Where the AI was wrong (and how I caught it) — fill in as we go
- _Placeholder: record at least one concrete miss here, e.g. an initial chunker that split mid-table
  and produced misleading retrievals; caught by testing with a tables-heavy PDF and adding
  page-aware chunking + overlap._

## Prompts that matter
- The RAG system prompt lives in `server/src/rag.ts` (`SYSTEM_PROMPT`). It is the single most
  important artifact for answer quality and is intentionally strict about refusing ungrounded answers.

# ViralLens Take-Home — Chat With Your Documents (extracted spec)

Build an app where anyone can sign up, upload their own documents, and chat with them using
retrieval-augmented generation (RAG). Build from scratch — no ready-made "chat with your docs"
template.

## Required stack
- TypeScript throughout
- Frontend: Next.js + Tailwind CSS
- Backend: Express
- Everything else is our choice

## Requirements derived from the "early user" quotes (these are the grading rubric)
1. **Grounded answers + citations** — "A wrong answer is worse than no answer, and I need to see
   where each answer came from." → Answer ONLY from retrieved context; show source (doc, page,
   snippet). If the answer isn't in the docs, say so. No hallucination.
2. **Privacy / multi-tenant isolation** — "My documents are private. Nobody else should ever see
   them, or anything taken from them." → Per-user auth; every chunk/embedding/query scoped to the
   owner. No cross-user leakage.
3. **Versioning** — "I upload a newer version... I can't have answers coming from the old one." →
   Re-uploading the same document supersedes the old version; retrieval only hits the active version.
4. **Robust parsing** — "long PDFs full of tables, not neat text." → Handle real PDFs, extract text
   page-by-page, chunk sensibly.
5. **Hard delete** — "When I delete something, I expect it to be gone." → Delete removes the document,
   its chunks AND its embeddings (cascade). Nothing retrievable afterwards.

## What to submit
- Repo with commit history
- A way to run it: deployed URL **or** one command that starts everything
- README: how to run, how it works, decisions/trade-offs, what we chose NOT to build and why,
  biggest risks
- AI setup: CLAUDE.md / prompts used, plus one place the AI was wrong and how we caught it
- Demo video: short demo + the one decision we'd defend hardest

## Deadline
48 hours from 2026-12-10 12:00 IST → ~2026-12-12 12:00 IST

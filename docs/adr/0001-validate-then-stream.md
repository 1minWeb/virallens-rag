# ADR-0001 — Validate-then-stream (safety over first-token latency)

**Status:** accepted

## Context
The product's core promise is that an answer is either grounded and cited or an honest
refusal — never an ungrounded draft. Token streaming normally starts emitting before the
answer is complete, which means a model could stream a confident sentence that later
fails grounding validation. By then the user has already read it.

## Decision
Compute the full answer, run the deterministic self-check (every cited chunk id is real;
every quoted snippet actually appears in its cited chunk; an "answered" reply with no
citations is downgraded to a refusal), and **only then** stream the validated text to the
UI. We give up first-token latency (NFR-01's ≤3s p95 target) to guarantee the UI never
renders an answer that failed validation.

## Consequences
- The UI only ever shows a validated answer or a refusal card (M-05, M-22, SEC-34).
- First-token latency is worse than a naive passthrough. Acceptable trade: *a wrong
  answer is worse than a slightly later one.* With the mock provider the delay is nil.
- If we later need true low-latency streaming, the move is to stream optimistically but
  gate the citation chips/footer behind validation — more complex, deferred.

Implemented in `server/src/chat.ts` + `server/src/rag.ts`.

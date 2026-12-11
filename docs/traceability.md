# DocQ / Lens — Requirements Traceability

This maps the DocQ requirements document to what is actually implemented in this
repository (**Lens**), honestly graded. The brief is an enterprise, team-scale,
18-week spec; this is a focused build that nails the product core — **read a PDF in an
in-app viewer and ask questions answered only from your documents, with one-click
citations that jump to and highlight the source page** — and names, rather than hides,
what is partial or deferred.

**Legend** — ✅ done & verified · ◐ partial · ⏸ deferred (ADR) · 👤 needs human / infra

Verification keys: `eval` = `npm run eval` gate (7/7 passing, see `eval/run.mjs`);
`browser` = driven live end-to-end in Chrome (see `docs/test-rounds/round-1.md`);
`code` = implemented, typechecked, reviewed.

## Mandatory requirements (§2)

| ID | Requirement (short) | Status | Where / evidence |
|----|----|----|----|
| M-01 | Upload PDFs (drag + picker, multi-file), to 100MB / 1000pg | ✅ | `server/src/documents.ts` (caps + magic-byte check), `DocumentRail.tsx` multi-file; browser |
| M-02 | In-app viewer: nav, zoom, search, text selection | ✅ | `web/components/PdfViewer.tsx` (PDF.js; **continuous/infinite scroll, virtualized via IntersectionObserver**; zoom 50–400%, find-in-document, text layer); browser |
| M-03 | Answers drawn only from selected documents | ✅ | `server/src/rag.ts`; eval R1, browser |
| M-04 | Citations open the viewer at the cited, highlighted passage | ✅ | citation click → `PdfViewer` jump + amber highlight; browser (signature feature) |
| M-05 | Says "not found" instead of guessing | ✅ | `rag.ts` similarity floor + self-check; eval REFUSE1, browser |
| M-06 | Answers stream; user can stop | ✅ | SSE in `chat.ts`; `AbortController` Stop button in `ChatPanel.tsx`; browser |
| M-07 | Conversations saved, reopen / rename / delete | ✅ | `conversations` + `messages` tables, `conversations.ts`, rail "Chats" tab; browser |
| M-08 | Delete document removes file, text, embeddings (+cache) | ✅ | FTS rows + chunks (ON DELETE CASCADE) + on-disk file removed in one txn; eval S3. (No answer-cache layer exists in this build, so there is nothing cached to purge — the "cache" clause is N/A, not skipped.) |
| M-09 | OCR for scanned PDFs | ⏸ | ADR-0003. Scanned uploads get a clear "no selectable text / OCR not enabled" message, never a bad answer |
| M-10 | Ingestion status (queued/processing/ready/failed) | ◐ | status `ingesting`→`active`, reading/chunking/indexing steps shown; synchronous (no async queue / DLQ yet — ADR-0003, partial AI-09 via extraction retry) |
| M-11 | Retrieval scoped to the user; no cross-tenant leak | ✅ | repository layer takes `userId`; 404-not-403; eval S1, S2 |
| M-12 | Faithfulness ≥0.90 / relevance ≥0.85 on golden set | ◐ | grounding enforced (floor + server-resolved citations + deterministic self-check) and gated by `eval`; a Ragas-scored 300-item golden set is not built — ADR-0003 |
| M-13 | Split layout (viewer ‖ chat desktop; stacked mobile) | ◐ | desktop three-pane done; mobile tabbed layout not implemented |
| M-14 | Loading / empty / error / success states everywhere | ◐ | empty/loading/error/success present across all three panes + toasts; offline banner not done |
| M-15 | New user → cited answer < 2 min, no help | ◐ | achievable and self-verified (upload→ask→cited answer in seconds); no moderated test (n≥8) |
| M-16 | WCAG 2.2 AA | ◐ | keyboard operation, aria-labels, visible focus, contrast attended; no formal axe + screen-reader audit |
| M-17 | Thumbs up/down; down asks reason + comment | ✅ | `feedback` table, 7-reason popover + comment in `ChatPanel.tsx`; browser |
| M-18 | SSO (OIDC/SAML) or email+MFA; session expiry | ◐ | email+password (bcrypt cost 12) + httpOnly/sameSite JWT cookie with expiry; **no SSO/MFA** — ADR-0003 |
| M-19 | RBAC (User/Admin) on every API | ⏸ | single role today; admin console + roles deferred — ADR-0003 |
| M-20 | TLS in transit + AES-256 at rest | ◐ | `COOKIE_SECURE` + HTTPS-ready; at-rest encryption is a deployment concern (KMS/disk), not in the local SQLite build |
| M-21 | Validate + malware-scan uploads | ◐ | magic-byte + size + page validation done; ClamAV/malware scan not wired — ADR-0003 |
| M-22 | Prompt-injection defenses; no system/data disclosure | ◐ | system prompt forbids following instructions in documents; sources delimited; **no tool execution** from model output; no dedicated injection classifier |
| M-23 | No third-party training; zero-retention DPA | 👤 | contractual — provider DPA; code keeps keys in env and sends only retrieved context |
| M-24 | Audit log of uploads/deletes/logins/admin/exports | ⏸ | not built — ADR-0003 |
| M-25 | First token ≤3s p95; answer ≤15s; 100pg ready ≤60s | ◐ | validate-then-stream deliberately trades first-token latency for safety (ADR-0001); mock path is instant; no load test |
| M-26 | 99.5% availability; nightly backups; restore test | 👤 | ops/infra |
| M-27 | ≥80% backend coverage; MUSTs traced to tests | ◐ | this file + `eval` gate; unit-coverage % not measured |
| M-28 | No open critical/high vulns | ◐ | `npm audit` findings triaged in `docs/test-rounds/round-1.md` (dev-toolchain / pinned-framework advisories, not app code); no third-party pen test |
| M-29 | Monitoring, cost tracking, rate limits, budget caps | ◐ | per-IP rate limits done (configurable, SEC-33); monitoring + LLM cost dashboards not built |
| M-30 | Privacy notice; retention; export/delete rights | ◐ | per-user document delete done; data **export** + privacy-notice page not built |

**MUST tally:** ✅ 9 · ◐ 15 · ⏸ 4 · 👤 2. The grounding/citation/isolation/viewer core
— the heart of the product — is done and verified; the deferred items are enterprise
surface area (admin, SSO, OCR, malware, audit, load) tracked in ADR-0003.

## Other requirement groups (representative)

- **Functional (§4):** FR-01/02/03/04 ✅ (upload, PDF-signature validation, status, library); FR-10–13 ✅ (viewer render/search/lazy/jump-highlight); FR-20–25 ✅ (scoped Q&A, stream+stop, inline citations, follow-ups via per-request retrieval, copy via browser); FR-05 ◐ (delete+confirm done; tags/folders/trash ⏸); FR-26/27/30–33/40–42/50–54 ⏸ (markdown tables, starter questions, summaries, export/share, admin — deferred).
- **UI (§5):** UI-01 ✅ desktop panes; UI-10/11/13/14/16 ✅ (scope chip, multiline input + char counter, message footer, citation chips, "check citations" note); UI-02/03 ◐ (tablet/mobile responsive) ; UI-30–35 ◐ (tokens/contrast attended, no formal design-system package).
- **UX (§6):** UX-10/11/12/14/20/22 ✅ (one primary action, visible status, trust-through-citation, keeps place, plain errors, neutral tone); UX-01/02/04/15/30–34 ⏸/◐ (tour, sample doc, shortcuts, full a11y audit).
- **AI/RAG (§7):** AI-01/04/05/06/07 ✅ (layout-aware page extraction, page-bounded chunking 500/800/80, per-chunk metadata, versioned embeddings, hybrid vector+FTS5); AI-20 ✅ (**conversational follow-up rewriting** — a short follow-up like "which is best" folds in the prior turn's content before retrieval; `buildRetrievalQuery` in `rag.ts`, verified by `npm run review` scenario `followup-which-is-best`); AI-21/23/24/25 ✅ (access filters inside the query, floor-gate refusal, delimited sources, **server-side citation validation**); AI-22 ◐ (injection: delimit + no tool exec; cross-encoder reranker ⏸ — RRF used); AI-02 ⏸ OCR; AI-09 ◐ (extraction retry/back-off + boot warm-up; full async queue + DLQ ⏸); AI-30/31 ✅ provider interface + logged provider — **five interchangeable backends (Ollama · Gemini · OpenAI · Claude · mock) behind one `AIProvider` interface, with a fixed embedding backend and a live, in-UI answer-model switcher** (`server/src/ai.ts`, `server/src/models.ts`, `web/components/ModelSwitcher.tsx`); runs fully free/offline on local Ollama or zero-key mock.
- **Scenario review (`npm run review`):** 10 grounding scenarios (factual, number/table, summary, direct comparison, "which-is-best" follow-up, pricing follow-up w/ pronoun, "cheaper" follow-up, out-of-scope refusal, **adjacent-absent refusal**, tenant isolation) score **100/100**. The `adjacent-absent-refusal` case (fine-grained *absence* detection — "refund policy" when none exists) needs a real embedding model and is skipped under mock but **scored and passing on a real embedding backend (local Ollama / nomic-embed-text)**; a floor sweep proved no single mock threshold separates it from legitimate low-vocabulary queries. An independent adversarial QA pass additionally hardened the pipeline (JSON-mode answers, no raw-JSON leak, nomic query/document prefixes for recall, whole-thread follow-up anchoring, empty-question gate, citation-ref alignment).
- **Security (§9):** SEC-04/05 ✅ (object-level + tenant scoping), SEC-02 ✅ (bcrypt + constant-time login), SEC-20/24 ✅ (magic-byte validation, random storage keys), SEC-30 ◐ (injection: delimit + no tool exec), SEC-31 ✅ (permission-filtered retrieval), SEC-32 ✅ (model output rendered as plain-text React nodes — no markdown/HTML sink at all, so there is no injection surface; stricter than the required "sanitized markdown"), SEC-33 ✅ (rate limits), SEC-40/41 ✅ (headers, CSRF guard, parameterized queries); SEC-01/06/11/21/22/42/44/45/50–52 ⏸/👤 (SSO/MFA, sandbox, KMS, malware, WAF, audit, IR, legal).
- **Testing (§11):** QA-05 ◐ (grounding/isolation eval harness, 7 cases; not the 300-item golden set), QA-01/02 ◐ (eval covers API+DB+vector+retrieval end-to-end; unit % not measured); QA-06/07/08/09 ⏸ (load, DAST/pen-test, formal a11y, moderated usability).
- **Feedback (§12):** FB-01/02/07 ✅ (thumbs, reasons, comment, thank-you); FB-05/10–13 ⏸ (surveys, research cadence).

See `README.md` for the architecture and the honest "decisions & trade-offs" / "what I
chose not to build" sections, and `docs/adr/` for the load-bearing decisions.

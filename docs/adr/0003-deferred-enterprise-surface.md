# ADR-0003 — Deferred enterprise surface (OCR, SSO/MFA, RBAC/admin, malware, audit, async queue)

**Status:** accepted (deferred with intent)

## Context
The DocQ brief is an 18-week, team-scale enterprise spec. A focused single-build can nail
the product core (grounded cited Q&A + in-app viewer + per-user isolation + history +
feedback) and must be **honest** about the enterprise surface it does not build, rather
than stub it.

## Decision — build the core, defer the surface, keep the seams
Deferred, each with the seam that makes it a contained future change:

- **OCR for scanned PDFs (M-09, AI-02).** Scanned uploads are detected (no selectable
  text) and get a clear message instead of a silent bad answer. Seam: ingestion already
  runs per-page text extraction; OCR slots in as an alternate page-text source.
- **SSO/MFA (M-18, SEC-01).** Email+password+bcrypt+JWT cookie today. Seam: auth is a
  middleware (`requireAuth`) + a provider-agnostic session cookie; OIDC/SAML is an added
  auth route, not a rewrite.
- **RBAC + admin console (M-19, FR-50–54).** Single role today. Seam: every data access is
  already `userId`-scoped at the repository layer; a `role` column + an `isAdmin` guard is
  additive.
- **Malware scan (M-21, SEC-21).** Magic-byte + size + page validation done. Seam: scan is
  a step between upload acceptance and ingestion, before any parsing.
- **Audit log (M-24, SEC-44).** Not built. Seam: a single `auditEvent` write helper called
  from the mutating routes (upload/delete/login/admin).
- **Async ingestion queue + DLQ (AI-09).** Ingestion is synchronous with a cold-start
  **retry + boot warm-up** (partial AI-09). Seam: ingest already writes into an *inactive*
  version and flips to `active` only on commit — the exact boundary a background worker
  needs.
- **Ragas-scored 300-item golden set (M-12, QA-05).** Grounding is enforced and gated by a
  7-case security/grounding `eval`; the large scored set is the next quality investment.
- **Load/perf harness, DAST/pen-test, formal a11y + moderated usability (M-25/28, QA-06–09).**
- **Zero-retention DPA, backups/SLO, data residency (M-23/26, SEC-15).** Human / infra /
  contractual.

## Consequences
- The shipped build is production-*leaning* for its core and explicitly scoped elsewhere;
  `docs/traceability.md` grades every item.
- Nothing shipped is a stub: features present are real; features absent are named, not
  faked.

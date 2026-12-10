# ADR-0002 — Paged PDF.js viewer, and base64-JSON file delivery

**Status:** accepted

## Context
M-02/M-04/M-13 need an in-app viewer that renders the real PDF, supports navigation /
zoom / search / text selection, and can **jump to a cited page and highlight the
passage**. Two sub-decisions mattered.

## Decision 1 — Paged rendering, not continuous virtualization
Render only the current page (canvas + PDF.js text layer), with page navigation. A
1,000-page PDF therefore "opens" instantly because we never render pages the user isn't
on (satisfies FR-13 by construction), and the text-layer / highlight / search logic stays
simple and correct. Continuous-scroll virtualization is the richer UX and the documented
next step; paged is the honest, shippable choice in the time box.

Highlighting works by concatenating the page's text-layer spans in reading order, finding
the citation quote (with shorter-prefix fallbacks for reflowed/truncated quotes), and
marking the covering spans — no dependency on per-glyph bounding boxes.

## Decision 2 — Deliver the file as base64-in-JSON
The viewer fetches the PDF bytes and hands them to PDF.js as `data` rather than letting
PDF.js fetch an `application/pdf` URL. The bytes are delivered **base64-encoded inside a
JSON body** from `GET /api/documents/:id/content`.

Why: a streamed `application/pdf` (or any binary) document response is treated by some
sandboxed/automated browser hosts as a file download and intercepted; a JSON response
never is. JSON delivery is portable across every browser/host context and avoids browser
PDF-plugin quirks. Cost is ~33% transfer overhead and an in-memory read, immaterial at
take-home scale. A streamed, range-request binary endpoint is the production optimization
when large files dominate.

## Consequences
- Viewer renders, navigates, zooms, searches, and highlights citations — verified live.
- Large (100MB) files are read fully into memory per open; the streaming/range endpoint
  is the first scale upgrade here.

Implemented in `web/components/PdfViewer.tsx` + `server/src/documents.ts`.

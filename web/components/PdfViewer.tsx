'use client';

// In-app PDF viewer (M-02 / FR-10-13). Renders the real uploaded PDF with PDF.js:
// page navigation, zoom, in-document search, selectable text, and — the signature
// feature — "open at a citation": jump to the cited page and highlight the passage.
//
// Design choice (see ADR-0002): a PAGED viewer that renders only the current page.
// This makes a 1,000-page PDF "open" instantly (we never render pages you aren't on)
// and keeps the text-layer/highlight logic simple and correct. Continuous-scroll
// virtualization is the richer alternative; paged is the honest, shippable choice.

import { useCallback, useEffect, useRef, useState } from 'react';
import 'pdfjs-dist/web/pdf_viewer.css';
import { api, Doc } from '@/lib/api';
import { Icon } from './icons';

export interface JumpTarget {
  docId: string;
  page: number;
  quote: string;
  nonce: number; // bump to re-trigger even for the same page/quote
}

// pdfjs is loaded lazily (browser-only) to keep it out of SSR.
let pdfjsPromise: Promise<any> | null = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function PdfViewer({ doc, jump }: { doc: Doc | null; jump: JumpTarget | null }) {
  const [pdf, setPdf] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.25);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errMsg, setErrMsg] = useState('');

  // search
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<number[]>([]); // one page number per occurrence
  const [hitIdx, setHitIdx] = useState(0);
  const textCache = useRef<Map<number, string>>(new Map());

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<any>(null);
  // Highlight to apply after the next render (from a citation jump or search).
  const pendingHl = useRef<{ quote: string; cls: string } | null>(null);

  // --- load the document when the active doc changes ---
  useEffect(() => {
    if (!doc) { setPdf(null); setStatus('idle'); return; }
    let cancelled = false;
    setStatus('loading');
    setErrMsg('');
    textCache.current.clear();
    setHits([]); setQuery('');
    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        // Fetch the file as base64-in-JSON (sends the auth cookie + CSRF header), decode
        // to bytes, and hand the Uint8Array to PDF.js as `data`. JSON delivery works in
        // every browser/host context (nothing treats it as a file download).
        const res = await fetch(api.documentFileUrl(doc.id), {
          credentials: 'include',
          headers: { 'X-Requested-With': 'fetch' },
        });
        if (!res.ok) throw new Error(`file ${res.status}`);
        const { base64 } = await res.json();
        const bin = atob(base64);
        const data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
        if (cancelled) return;
        const task = pdfjs.getDocument({ data });
        const loaded = await task.promise;
        if (cancelled) { loaded.destroy?.(); return; }
        setPdf(loaded);
        setNumPages(loaded.numPages);
        setPageNum(1);
        setPageInput('1');
        setStatus('ready');
      } catch (e: any) {
        if (!cancelled) { setStatus('error'); setErrMsg('This PDF could not be displayed.'); }
      }
    })();
    return () => { cancelled = true; };
  }, [doc]);

  // --- render the current page (canvas + text layer) ---
  const renderPage = useCallback(async () => {
    if (!pdf || !canvasRef.current || !textLayerRef.current) return;
    renderTaskRef.current?.cancel?.();
    const pdfjs = await loadPdfjs();
    let page;
    try {
      page = await pdf.getPage(pageNum);
    } catch {
      return;
    }
    const viewport = page.getViewport({ scale });
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const task = page.render({ canvasContext: ctx, viewport });
    renderTaskRef.current = task;
    try {
      await task.promise;
    } catch {
      return; // render cancelled (page/zoom changed) — a newer render is in flight
    }

    // Text layer for selection + highlight (FR-10). Rebuild each render.
    const layer = textLayerRef.current;
    layer.replaceChildren();
    layer.style.width = `${Math.floor(viewport.width)}px`;
    layer.style.height = `${Math.floor(viewport.height)}px`;
    layer.style.setProperty('--scale-factor', String(scale));
    const textContent = await page.getTextContent();
    const textLayer = new pdfjs.TextLayer({ textContentSource: textContent, container: layer, viewport });
    await textLayer.render();

    // Apply any pending highlight (citation jump or search) now that spans exist.
    if (pendingHl.current) {
      const { quote, cls } = pendingHl.current;
      applyHighlight(textLayer.textDivs as HTMLElement[], quote, cls);
      pendingHl.current = null;
    } else if (query) {
      applyHighlight(textLayer.textDivs as HTMLElement[], query, 'search-hl', true);
    }
  }, [pdf, pageNum, scale, query]);

  useEffect(() => { renderPage(); }, [renderPage]);

  // --- citation jump: go to the page, then highlight the quote ---
  useEffect(() => {
    if (!jump || !doc || jump.docId !== doc.id) return;
    pendingHl.current = { quote: jump.quote, cls: 'cite-hl' };
    const target = Math.min(Math.max(1, jump.page), numPages || jump.page);
    setPageInput(String(target));
    if (target === pageNum) {
      // same page — re-render to re-apply the (restarted) highlight
      renderPage();
    } else {
      setPageNum(target);
    }
    scrollRef.current?.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump]);

  function go(n: number) {
    const target = Math.min(Math.max(1, n), numPages);
    setPageNum(target);
    setPageInput(String(target));
    scrollRef.current?.scrollTo({ top: 0 });
  }

  function zoom(dir: 1 | -1) {
    const i = ZOOMS.indexOf(scale);
    const next = ZOOMS[Math.min(Math.max(0, (i < 0 ? 2 : i) + dir), ZOOMS.length - 1)];
    setScale(next);
  }

  // --- in-document search across pages (FR-11) ---
  async function runSearch(q: string) {
    const needle = norm(q);
    if (!needle || !pdf) { setHits([]); setHitIdx(0); return; }
    const found: number[] = [];
    for (let p = 1; p <= numPages; p++) {
      let text = textCache.current.get(p);
      if (text === undefined) {
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        text = norm(tc.items.map((it: any) => it.str ?? '').join(' '));
        textCache.current.set(p, text);
      }
      let from = 0;
      for (;;) {
        const at = text.indexOf(needle, from);
        if (at === -1) break;
        found.push(p);
        from = at + needle.length;
      }
    }
    setHits(found);
    setHitIdx(0);
    if (found.length) go(found[0]);
  }

  function gotoHit(delta: number) {
    if (!hits.length) return;
    const next = (hitIdx + delta + hits.length) % hits.length;
    setHitIdx(next);
    go(hits[next]);
  }

  // ---------- render ----------
  if (!doc) {
    return (
      <section className="flex min-w-0 flex-1 flex-col items-center justify-center border-x border-line/8 bg-canvas/30 text-center">
        <div className="relative mb-4 flex h-16 w-16 items-center justify-center">
          <div className="absolute inset-0 rounded-2xl bg-accent-grad opacity-10 blur-xl" />
          <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-line/10 bg-surface text-accent-ink shadow-card"><Icon.Doc width={24} height={24} /></div>
        </div>
        <p className="text-base font-semibold text-ink/70">No document open</p>
        <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted">Pick a document on the left to read it here, or click a citation in an answer to jump straight to its source page.</p>
      </section>
    );
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col border-x border-line/8 bg-canvas/30">
      {/* toolbar */}
      <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/8 px-3 py-2.5 text-xs">
        <div className="flex items-center gap-1">
          <button aria-label="Previous page" disabled={pageNum <= 1} onClick={() => go(pageNum - 1)} className="rounded-md p-1 text-muted hover:bg-line/8 disabled:opacity-30"><Icon.ChevronLeft /></button>
          <form onSubmit={(e) => { e.preventDefault(); go(parseInt(pageInput, 10) || 1); }} className="flex items-center gap-1">
            <input aria-label="Page number" value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
              className="w-10 rounded-md border border-line/12 bg-surface px-1.5 py-1 text-center tabular-nums outline-none focus:border-accent/50" />
            <span className="text-ink/40">/ {numPages || '—'}</span>
          </form>
          <button aria-label="Next page" disabled={pageNum >= numPages} onClick={() => go(pageNum + 1)} className="rounded-md p-1 text-muted hover:bg-line/8 disabled:opacity-30"><Icon.ChevronRight /></button>
        </div>

        <div className="flex items-center gap-1">
          <button aria-label="Zoom out" onClick={() => zoom(-1)} className="rounded-md p-1 text-muted hover:bg-line/8"><Icon.ZoomOut /></button>
          <span className="w-10 text-center tabular-nums text-ink/50">{Math.round(scale * 100)}%</span>
          <button aria-label="Zoom in" onClick={() => zoom(1)} className="rounded-md p-1 text-muted hover:bg-line/8"><Icon.ZoomIn /></button>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); runSearch(query); }} className="ml-auto flex items-center gap-1 rounded-lg border border-line/12 bg-surface px-2 py-1">
          <span className="text-muted"><Icon.Search /></span>
          <input aria-label="Search in document" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in document"
            className="w-32 bg-transparent text-xs outline-none placeholder:text-muted/70" />
          {hits.length > 0 && (
            <>
              <span className="text-2xs tabular-nums text-ink/40">{hitIdx + 1}/{hits.length}</span>
              <button type="button" aria-label="Previous match" onClick={() => gotoHit(-1)} className="rounded p-0.5 text-ink/50 hover:bg-line/8"><Icon.ChevronLeft width={13} height={13} /></button>
              <button type="button" aria-label="Next match" onClick={() => gotoHit(1)} className="rounded p-0.5 text-ink/50 hover:bg-line/8"><Icon.ChevronRight width={13} height={13} /></button>
            </>
          )}
          {query && hits.length === 0 && <span className="text-2xs text-muted">no hits</span>}
        </form>
      </div>

      {/* page surface */}
      <div ref={scrollRef} className="relative flex-1 overflow-auto bg-line/[0.03] p-5">
        {status === 'loading' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
            <span className="text-sm text-muted">Loading document…</span>
          </div>
        )}
        {status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center">
            <p className="text-13 font-medium text-ink/70">{errMsg}</p>
            <p className="text-xs text-muted">The file may still be processing, or the format isn’t supported.</p>
          </div>
        )}
        <div className="mx-auto w-fit">
          <div className="pdf-page relative shadow-lift ring-1 ring-line/8">
            <canvas ref={canvasRef} className="block" />
            <div ref={textLayerRef} className="textLayer" />
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Highlight a run of text spans whose concatenated reading-order text contains the
 * needle. Used for both citation highlight and in-document search. When `all` is set,
 * highlight every occurrence (search); otherwise the first match (citation).
 */
function applyHighlight(spans: HTMLElement[], needleRaw: string, cls: string, all = false) {
  const needle = norm(needleRaw).slice(0, 140);
  if (!needle || spans.length === 0) return;
  spans.forEach((s) => s.classList.remove('cite-hl', 'search-hl'));

  // Build a concatenated normalized string with a map back to spans.
  let concat = '';
  const ranges: { start: number; end: number; span: HTMLElement }[] = [];
  for (const span of spans) {
    const t = norm(span.textContent || '');
    if (!t) continue;
    const start = concat.length;
    concat += t + ' ';
    ranges.push({ start, end: concat.length - 1, span });
  }

  let needles = [needle];
  if (!all && concat.indexOf(needle) === -1) {
    // Citation fallback: try a shorter prefix (quotes can be truncated/reflowed).
    needles = [needle.slice(0, 60), needle.slice(0, 30)].filter(Boolean);
  }

  let firstSpan: HTMLElement | null = null;
  for (const n of needles) {
    if (!n) continue;
    let from = 0;
    let matched = false;
    for (;;) {
      const at = concat.indexOf(n, from);
      if (at === -1) break;
      matched = true;
      const end = at + n.length;
      for (const r of ranges) {
        if (r.end > at && r.start < end) {
          r.span.classList.add(cls);
          if (!firstSpan) firstSpan = r.span;
        }
      }
      if (!all) break;
      from = end;
    }
    if (matched && !all) break;
  }
  firstSpan?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

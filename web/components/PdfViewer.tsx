'use client';

// In-app PDF viewer (M-02 / FR-10-13). Renders the real uploaded PDF with PDF.js:
// CONTINUOUS (infinite) scroll, zoom, in-document search, selectable text, and — the
// signature feature — "open at a citation": scroll to the cited page and highlight it.
//
// Continuous scroll is VIRTUALIZED (ADR-0002, revised): every page gets a correctly-sized
// placeholder, but a page's canvas + text layer are only rendered while it is near the
// viewport (IntersectionObserver) and are cleared when it scrolls far away. So a 1,000-page
// PDF scrolls smoothly without rendering — or holding in memory — pages you can't see.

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
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1); // most-visible page (toolbar indicator)
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.25);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errMsg, setErrMsg] = useState('');
  // Unscaled page-1 dimensions used to size placeholders before a page renders.
  const [base, setBase] = useState<{ w: number; h: number }>({ w: 612, h: 792 });

  // search
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<number[]>([]);
  const [hitIdx, setHitIdx] = useState(0);
  const textCache = useRef<Map<number, string>>(new Map());

  const scrollRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<any>(null);
  const pageEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const renderedScale = useRef<Map<number, number>>(new Map()); // page -> scale it's rendered at
  const renderTasks = useRef<Map<number, any>>(new Map());
  const pendingHl = useRef<{ page: number; quote: string; cls: string } | null>(null);
  const scaleRef = useRef(scale);
  const queryRef = useRef(query);
  useEffect(() => { scaleRef.current = scale; }, [scale]);
  useEffect(() => { queryRef.current = query; }, [query]);

  // --- load the document when the active doc changes ---
  useEffect(() => {
    if (!doc) { pdfRef.current = null; setNumPages(0); setStatus('idle'); return; }
    let cancelled = false;
    setStatus('loading'); setErrMsg(''); textCache.current.clear(); setHits([]); setQuery('');
    renderedScale.current.clear(); pageEls.current.clear();
    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        const res = await fetch(api.documentFileUrl(doc.id), { credentials: 'include', headers: { 'X-Requested-With': 'fetch' } });
        if (!res.ok) throw new Error(`file ${res.status}`);
        const { base64 } = await res.json();
        const bin = atob(base64);
        const data = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
        if (cancelled) return;
        const loaded = await pdfjs.getDocument({ data }).promise;
        if (cancelled) { loaded.destroy?.(); return; }
        try { const p1 = await loaded.getPage(1); const vp = p1.getViewport({ scale: 1 }); if (!cancelled) setBase({ w: vp.width, h: vp.height }); } catch { /* keep default */ }
        pdfRef.current = loaded;
        setNumPages(loaded.numPages);
        setPageNum(1); setPageInput('1');
        setStatus('ready');
      } catch {
        if (!cancelled) { setStatus('error'); setErrMsg('This PDF could not be displayed.'); }
      }
    })();
    return () => { cancelled = true; };
  }, [doc]);

  // --- render one page's canvas + text layer (idempotent per scale) ---
  const renderPage = useCallback(async (p: number) => {
    const pdf = pdfRef.current;
    const wrapper = pageEls.current.get(p);
    if (!pdf || !wrapper) return;
    const sc = scaleRef.current;
    if (renderedScale.current.get(p) === sc && !(pendingHl.current && pendingHl.current.page === p)) return;
    const canvas = wrapper.querySelector('canvas') as HTMLCanvasElement | null;
    const layer = wrapper.querySelector('.textLayer') as HTMLDivElement | null;
    if (!canvas || !layer) return;
    const pdfjs = await loadPdfjs();
    let page;
    try { page = await pdf.getPage(p); } catch { return; }
    const viewport = page.getViewport({ scale: sc });
    renderTasks.current.get(p)?.cancel?.();
    const ctx = canvas.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const task = page.render({ canvasContext: ctx, viewport });
    renderTasks.current.set(p, task);
    try { await task.promise; } catch { return; } // cancelled — newer render in flight
    layer.replaceChildren();
    layer.style.width = `${Math.floor(viewport.width)}px`;
    layer.style.height = `${Math.floor(viewport.height)}px`;
    layer.style.setProperty('--scale-factor', String(sc));
    const tc = await page.getTextContent();
    const tl = new pdfjs.TextLayer({ textContentSource: tc, container: layer, viewport });
    await tl.render();
    renderedScale.current.set(p, sc);
    if (pendingHl.current && pendingHl.current.page === p) {
      applyHighlight(tl.textDivs as HTMLElement[], pendingHl.current.quote, pendingHl.current.cls);
      pendingHl.current = null;
    } else if (queryRef.current) {
      applyHighlight(tl.textDivs as HTMLElement[], queryRef.current, 'search-hl', true);
    }
  }, []);

  const clearPage = useCallback((p: number) => {
    const wrapper = pageEls.current.get(p);
    if (!wrapper) return;
    renderTasks.current.get(p)?.cancel?.();
    const canvas = wrapper.querySelector('canvas') as HTMLCanvasElement | null;
    const layer = wrapper.querySelector('.textLayer') as HTMLDivElement | null;
    if (canvas) { canvas.width = 0; canvas.height = 0; canvas.style.width = ''; canvas.style.height = ''; }
    if (layer) layer.replaceChildren();
    renderedScale.current.delete(p);
  }, []);

  // --- lazy render / unload near the viewport, and track the most-visible page ---
  useEffect(() => {
    if (status !== 'ready' || !scrollRef.current) return;
    const root = scrollRef.current;
    // Render pages within ~1 screen of the viewport; unload the rest.
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        const p = Number((e.target as HTMLElement).dataset.page);
        if (e.isIntersecting) renderPage(p); else clearPage(p);
      }),
      { root, rootMargin: '900px 0px', threshold: 0.01 },
    );
    // Toolbar page number = the page occupying the most of the viewport.
    const seen = new Map<number, number>();
    const io2 = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => seen.set(Number((e.target as HTMLElement).dataset.page), e.isIntersecting ? e.intersectionRatio : 0));
        let best = pageNum, bestR = -1;
        seen.forEach((r, p) => { if (r > bestR) { bestR = r; best = p; } });
        if (bestR > 0) { setPageNum(best); setPageInput(String(best)); }
      },
      { root, threshold: [0.1, 0.3, 0.5, 0.8] },
    );
    pageEls.current.forEach((el) => { io.observe(el); io2.observe(el); });
    return () => { io.disconnect(); io2.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, numPages, renderPage, clearPage]);

  // --- re-render near-viewport pages when zoom changes ---
  useEffect(() => {
    if (status !== 'ready') return;
    renderedScale.current.clear();
    const root = scrollRef.current;
    if (!root) return;
    const rr = root.getBoundingClientRect();
    pageEls.current.forEach((el, p) => {
      const r = el.getBoundingClientRect();
      if (r.bottom > rr.top - 900 && r.top < rr.bottom + 900) renderPage(p);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale]);

  function scrollToPage(n: number) {
    const el = pageEls.current.get(n);
    const root = scrollRef.current;
    if (el && root) root.scrollTo({ top: el.offsetTop - 12, behavior: 'smooth' });
  }

  // --- citation jump: scroll to the page, then highlight the quote ---
  useEffect(() => {
    if (!jump || !doc || jump.docId !== doc.id || status !== 'ready') return;
    const target = Math.min(Math.max(1, jump.page), numPages || jump.page);
    pendingHl.current = { page: target, quote: jump.quote, cls: 'cite-hl' };
    scrollToPage(target);
    renderPage(target); // renders if needed, or re-applies highlight (pendingHl forces it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump]);

  function go(n: number) {
    const target = Math.min(Math.max(1, n), numPages);
    setPageNum(target); setPageInput(String(target));
    scrollToPage(target);
  }

  function zoom(dir: 1 | -1) {
    const i = ZOOMS.indexOf(scale);
    setScale(ZOOMS[Math.min(Math.max(0, (i < 0 ? 3 : i) + dir), ZOOMS.length - 1)]);
  }

  // --- in-document search across pages (FR-11) ---
  async function runSearch(q: string) {
    const needle = norm(q);
    const pdf = pdfRef.current;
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
    setHits(found); setHitIdx(0);
    if (found.length) go(found[0]);
  }

  function gotoHit(delta: number) {
    if (!hits.length) return;
    const next = (hitIdx + delta + hits.length) % hits.length;
    setHitIdx(next); go(hits[next]);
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

  const estW = base.w * scale;
  const estH = base.h * scale;

  return (
    <section className="flex min-w-0 flex-1 flex-col border-x border-line/8 bg-canvas/30">
      {/* toolbar */}
      <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/8 px-3 py-2.5 text-xs">
        <div className="flex items-center gap-1">
          <button aria-label="Previous page" disabled={pageNum <= 1} onClick={() => go(pageNum - 1)} className="rounded-md p-1 text-muted hover:bg-line/8 disabled:opacity-45"><Icon.ChevronLeft /></button>
          <form onSubmit={(e) => { e.preventDefault(); go(parseInt(pageInput, 10) || 1); }} className="flex items-center gap-1">
            <input aria-label="Page number" value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
              className="w-10 rounded-md border border-line/12 bg-surface px-1.5 py-1 text-center tabular-nums outline-none focus:border-accent/50" />
            <span className="text-muted">/ {numPages || '—'}</span>
          </form>
          <button aria-label="Next page" disabled={pageNum >= numPages} onClick={() => go(pageNum + 1)} className="rounded-md p-1 text-muted hover:bg-line/8 disabled:opacity-45"><Icon.ChevronRight /></button>
        </div>

        <div className="flex items-center gap-1">
          <button aria-label="Zoom out" onClick={() => zoom(-1)} className="rounded-md p-1 text-muted hover:bg-line/8"><Icon.ZoomOut /></button>
          <span className="w-10 text-center tabular-nums text-muted">{Math.round(scale * 100)}%</span>
          <button aria-label="Zoom in" onClick={() => zoom(1)} className="rounded-md p-1 text-muted hover:bg-line/8"><Icon.ZoomIn /></button>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); runSearch(query); }} className="ml-auto flex items-center gap-1 rounded-lg border border-line/12 bg-surface px-2 py-1">
          <span className="text-muted"><Icon.Search /></span>
          <input aria-label="Search in document" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in document"
            className="w-32 bg-transparent text-xs outline-none placeholder:text-muted/80" />
          {hits.length > 0 && (
            <>
              <span className="text-2xs tabular-nums text-muted">{hitIdx + 1}/{hits.length}</span>
              <button type="button" aria-label="Previous match" onClick={() => gotoHit(-1)} className="rounded p-0.5 text-muted hover:bg-line/8"><Icon.ChevronLeft width={13} height={13} /></button>
              <button type="button" aria-label="Next match" onClick={() => gotoHit(1)} className="rounded p-0.5 text-muted hover:bg-line/8"><Icon.ChevronRight width={13} height={13} /></button>
            </>
          )}
          {query && hits.length === 0 && <span className="text-2xs text-muted">no hits</span>}
        </form>
      </div>

      {/* continuous page surface */}
      <div ref={scrollRef} className="relative flex-1 overflow-auto bg-mat p-5">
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
        {status === 'ready' && (
          <div className="mx-auto flex w-fit flex-col items-center gap-5">
            {Array.from({ length: numPages }, (_, i) => i + 1).map((p) => (
              <div
                key={p}
                data-page={p}
                ref={(el) => { if (el) pageEls.current.set(p, el); else pageEls.current.delete(p); }}
                className="pdf-page relative shadow-lift ring-1 ring-line/8"
                style={{ width: estW, minHeight: estH }}
              >
                <canvas className="block" />
                <div className="textLayer" />
                <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-ink/55 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-canvas">{p}</span>
              </div>
            ))}
          </div>
        )}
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

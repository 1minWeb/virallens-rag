'use client';

import { RefObject, useEffect } from 'react';

/**
 * Accessible dialog behavior: move focus into the dialog on open, trap Tab within it,
 * close on Escape, close on outside-click, and restore focus to the opener on close.
 */
export function useDialog(open: boolean, onClose: () => void, ref: RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return;
    const el = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(
        el?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    // Initial focus.
    const first = focusables()[0] ?? el ?? undefined;
    first?.focus?.();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !el) return;
      const f = focusables();
      if (f.length === 0) return;
      const active = document.activeElement as HTMLElement;
      if (e.shiftKey && (active === f[0] || !el.contains(active))) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && active === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    const onPointer = (e: PointerEvent) => {
      if (el && !el.contains(e.target as Node)) onClose();
    };

    document.addEventListener('keydown', onKey, true);
    // Defer outside-click binding so the opening click doesn't immediately close it.
    const t = window.setTimeout(() => document.addEventListener('pointerdown', onPointer, true), 0);

    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      window.clearTimeout(t);
      opener?.focus?.();
    };
  }, [open, onClose, ref]);
}

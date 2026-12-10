// Lens brand system. The mark is an aperture/lens — concentric focal rings with a
// bright focal point and a "source ray", distinct from a generic search magnifier.
// Used ONLY as the brand (login + app header); other surfaces use their own glyphs.

export function LensGlyph({ size = 24, stroke = 2 }: { size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {/* aperture lens: an eye-shaped lens with a focal pupil + a source ray */}
      <path d="M2.6 12C6 7.2 18 7.2 21.4 12C18 16.8 6 16.8 2.6 12Z" strokeWidth={stroke} />
      <circle cx="12" cy="12" r="3.1" fill="currentColor" stroke="none" />
      <circle cx="10.7" cy="10.8" r="0.95" fill="#fff" fillOpacity="0.9" stroke="none" />
      <path d="M12 3.2V5.2M12 18.8v2" strokeWidth={stroke} opacity="0.55" />
    </svg>
  );
}

export function LogoTile({ size = 32, radius = 12 }: { size?: number; radius?: number }) {
  return (
    <span
      className="relative inline-flex items-center justify-center bg-accent-grad text-white ring-1 ring-white/15"
      style={{ width: size, height: size, borderRadius: radius, boxShadow: '0 6px 16px -6px rgb(var(--accent) / 0.65), inset 0 1px 0 rgb(255 255 255 / 0.25)' }}
    >
      <LensGlyph size={Math.round(size * 0.56)} stroke={2} />
    </span>
  );
}

export function Wordmark({ tileSize = 32 }: { tileSize?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoTile size={tileSize} />
      <span className="font-display text-lg font-bold leading-none tracking-tightest">Lens</span>
    </span>
  );
}

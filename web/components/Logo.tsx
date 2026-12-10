// Lens brand system. The mark is an aperture/lens — an eye-shaped lens with a focal
// pupil, catchlight, and source ray — distinct from a generic search magnifier.
// Signature moment: on the login lockup the aperture "focuses" into sharpness.

export function LensGlyph({ size = 24, stroke = 2, animated = false }: { size?: number; stroke?: number; animated?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={animated ? 'animate-focus-in' : undefined}>
      <path d="M2.6 12C6 7.2 18 7.2 21.4 12C18 16.8 6 16.8 2.6 12Z" strokeWidth={stroke} />
      <circle cx="12" cy="12" r="3.1" fill="currentColor" stroke="none" />
      <circle cx="10.7" cy="10.8" r="0.95" fill="#fff" fillOpacity="0.9" stroke="none" />
      <path d="M12 3.2V5.2M12 18.8v2" strokeWidth={stroke} opacity="0.55" />
    </svg>
  );
}

export function LogoTile({ size = 32, radius = 12, animated = false }: { size?: number; radius?: number; animated?: boolean }) {
  return (
    <span
      className="group relative inline-flex items-center justify-center bg-accent-grad text-white shadow-accent-md ring-1 ring-white/15"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      {/* a focal ring that blooms once on hover — a recurring brand motif */}
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] ring-2 ring-white/40 opacity-0 group-hover:animate-focus-ring" />
      <LensGlyph size={Math.round(size * 0.56)} stroke={2} animated={animated} />
    </span>
  );
}

export function Wordmark({ tileSize = 32, animated = false }: { tileSize?: number; animated?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoTile size={tileSize} animated={animated} />
      <span className="relative font-display text-lg font-bold leading-none tracking-tightest">
        Lens
        {/* signature focal accent — a gradient 'focus bar' under the wordmark */}
        <span aria-hidden className="absolute -bottom-1 left-0 h-[2px] w-5 rounded-full bg-accent-grad" />
      </span>
    </span>
  );
}

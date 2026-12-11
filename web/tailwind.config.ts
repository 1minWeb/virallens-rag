import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Theme-aware tokens (CSS vars in globals.css drive light/dark).
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        elevated: 'rgb(var(--elevated) / <alpha-value>)',
        line: 'rgb(var(--line) / <alpha-value>)',
        mat: 'rgb(var(--mat) / <alpha-value>)',
        signal: 'rgb(var(--signal) / <alpha-value>)',
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          2: 'rgb(var(--accent-2) / <alpha-value>)',
          soft: 'rgb(var(--accent-soft) / <alpha-value>)',
          ink: 'rgb(var(--accent-ink) / <alpha-value>)',
        },
        ok: { DEFAULT: 'rgb(var(--ok) / <alpha-value>)', soft: 'rgb(var(--ok-soft) / <alpha-value>)', ink: 'rgb(var(--ok-ink) / <alpha-value>)' },
        danger: { DEFAULT: 'rgb(var(--danger) / <alpha-value>)', soft: 'rgb(var(--danger-soft) / <alpha-value>)' },
        warn: { DEFAULT: 'rgb(var(--warn) / <alpha-value>)', soft: 'rgb(var(--warn-soft) / <alpha-value>)', ink: 'rgb(var(--warn-ink) / <alpha-value>)' },
      },
      // One intentional type scale (sizes + baked line-heights) — no more one-offs.
      fontSize: {
        '2xs': ['10.5px', '1.45'],
        xs: ['11.5px', '1.5'],
        sm: ['12.5px', '1.5'],
        '13': ['13px', '1.5'],
        base: ['14px', '1.55'],
        md: ['15px', '1.5'],
        lg: ['18px', '1.35'],
        xl: ['22px', '1.25'],
        display: ['26px', '1.12'],
      },
      // One radius ladder.
      borderRadius: { lg: '12px', xl: '16px', '2xl': '20px' },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'sans-serif'],
      },
      letterSpacing: { tightest: '-0.03em' },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / 0.04), 0 4px 12px rgb(var(--shadow) / 0.06), inset 0 1px 0 rgb(var(--elev-top) / var(--elev-alpha))',
        lift: '0 2px 4px rgb(var(--shadow) / 0.05), 0 14px 36px -8px rgb(var(--shadow) / 0.16), inset 0 1px 0 rgb(var(--elev-top) / var(--elev-alpha))',
        glow: '0 0 0 1px rgb(var(--accent) / 0.35), 0 8px 24px -6px rgb(var(--accent) / 0.45)',
        inset: 'inset 0 1px 0 0 rgb(255 255 255 / 0.06)',
        'accent-sm': '0 3px 10px -3px rgb(var(--accent) / 0.55)',
        'accent-md': '0 6px 18px -6px rgb(var(--accent) / 0.6)',
      },
      backgroundImage: {
        'accent-grad': 'linear-gradient(135deg, rgb(var(--accent)) 0%, rgb(var(--accent-2)) 100%)',
      },
      keyframes: {
        'fade-up': { '0%': { opacity: '0', transform: 'translateY(6px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        'scale-in': { '0%': { opacity: '0', transform: 'scale(0.97)' }, '100%': { opacity: '1', transform: 'scale(1)' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'pulse-ring': { '0%': { boxShadow: '0 0 0 0 rgb(var(--accent) / 0.5)' }, '100%': { boxShadow: '0 0 0 10px rgb(var(--accent) / 0)' } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-5px)' } },
        'cite-flash': { '0%': { backgroundColor: 'rgb(var(--accent) / 0.45)' }, '100%': { backgroundColor: 'rgb(var(--accent) / 0.14)' } },
        // Signature brand moment: the aperture "focuses" into sharpness on load.
        'focus-in': { '0%': { opacity: '0', filter: 'blur(5px)', transform: 'scale(1.25)' }, '60%': { filter: 'blur(0)' }, '100%': { opacity: '1', filter: 'blur(0)', transform: 'scale(1)' } },
        'focus-ring': { '0%': { transform: 'scale(0.6)', opacity: '0.7' }, '100%': { transform: 'scale(1.9)', opacity: '0' } },
        // Streaming + thinking states.
        caret: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0' } },
        'think-dot': { '0%,70%,100%': { opacity: '0.2', transform: 'translateY(0)' }, '35%': { opacity: '1', transform: 'translateY(-2px)' } },
        // The lens aperture "breathing" while it reasons — the signature loader motif.
        iris: { '0%,100%': { transform: 'scale(1)', opacity: '1' }, '50%': { transform: 'scale(0.68)', opacity: '0.55' } },
      },
      animation: {
        'fade-up': 'fade-up 0.3s cubic-bezier(0.22,1,0.36,1)',
        'scale-in': 'scale-in 0.22s cubic-bezier(0.22,1,0.36,1)',
        shimmer: 'shimmer 1.6s infinite',
        'pulse-ring': 'pulse-ring 1.5s ease-out infinite',
        float: 'float 6s ease-in-out infinite',
        'cite-flash': 'cite-flash 1.4s ease-out forwards',
        'focus-in': 'focus-in 0.6s cubic-bezier(0.22,1,0.36,1) both',
        'focus-ring': 'focus-ring 1.8s ease-out',
        caret: 'caret 1.1s step-end infinite',
        'think-dot': 'think-dot 1.3s ease-in-out infinite',
        iris: 'iris 1.5s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;

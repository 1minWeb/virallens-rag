import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Calm, confident palette: near-black ink on warm-neutral canvas, one indigo accent.
        ink: '#14161a',
        canvas: '#f7f7f5',
        accent: {
          DEFAULT: '#4f46e5',
          soft: '#eef2ff',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        'pulse-highlight': {
          '0%': { backgroundColor: 'rgba(79,70,229,0.28)' },
          '100%': { backgroundColor: 'rgba(79,70,229,0.08)' },
        },
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'pulse-highlight': 'pulse-highlight 1.1s ease-out forwards',
        'fade-up': 'fade-up 0.25s ease-out',
      },
    },
  },
  plugins: [],
};

export default config;

import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Lens — chat with your documents',
  description: 'Upload your documents and get answers you can trust, with the source for every claim.',
};

// Set the theme before first paint (no flash). Respects a saved choice, else OS.
const themeInit = `(function(){try{var t=localStorage.getItem('lens-theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeInit }} /></head>
      <body>{children}</body>
    </html>
  );
}

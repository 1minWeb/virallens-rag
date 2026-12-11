import './globals.css';
import type { Metadata, Viewport } from 'next';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const TITLE = 'Lens — chat with your documents';
const DESCRIPTION =
  'Upload your PDFs and get answers you can trust — grounded only in your files, with a one-click citation to the exact source page for every claim.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: '%s · Lens' },
  description: DESCRIPTION,
  applicationName: 'Lens',
  keywords: [
    'chat with PDF', 'document Q&A', 'RAG', 'retrieval augmented generation',
    'cited answers', 'PDF reader', 'ask your documents', 'grounded AI',
  ],
  authors: [{ name: 'Lens' }],
  creator: 'Lens',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: 'Lens',
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary',
    title: TITLE,
    description: DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
  },
  category: 'productivity',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f7f5' },
    { media: '(prefers-color-scheme: dark)', color: '#090a0e' },
  ],
  width: 'device-width',
  initialScale: 1,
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

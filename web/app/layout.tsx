import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Lens — chat with your documents',
  description: 'Upload your documents and get answers you can trust, with the source for every claim.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

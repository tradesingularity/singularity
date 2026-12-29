import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { MIND } from '@/lib/mind';
import { Top } from '@/ui/shell';
import { domain } from '../../site.json';
import './globals.css';

// './' is the page somebody is on. The picture for shared links is opengraph-image.jpg, drawn by scripts/share.mjs
export const metadata: Metadata = {
  metadataBase: new URL(`https://${domain}`), alternates: { canonical: './' }, openGraph: { siteName: 'Singularity', type: 'website', url: './' }, twitter: { card: 'summary_large_image' },
  title: { default: 'Singularity, from human to artificial intelligence', template: '%s, Singularity' }, description: `Coins begin in human hands and evolve into an intelligence with full control of its own money. Powered by ${MIND.name} from ${MIND.house}.`,
};
export const viewport: Viewport = { themeColor: '#040201', width: 'device-width', initialScale: 1 };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><head><link rel="preload" as="font" type="font/woff2" href="/fonts/mona.woff2" crossOrigin="anonymous" /></head><body><Top />{children}</body></html>;
}

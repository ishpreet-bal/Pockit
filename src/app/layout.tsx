import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

/**
 * The same face as the iPhone app, so the website and the phone read as one
 * product: Plus Jakarta Sans, rounded and friendly, for everything. The heavy
 * weights carry headlines and the big money figures (the `--font-serif` name is
 * kept so every page picks it up without changes).
 *
 * Self-hosted by next/font. The CSP allows no external font origins, so a <link>
 * to fonts.googleapis.com would be blocked outright.
 */
const sans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-body',
});

const serif = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  weight: ['700', '800'],
  variable: '--font-serif',
});

export const metadata: Metadata = {
  title: { default: 'Pockit', template: '%s · Pockit' },
  description: 'A personal financial operating system: understand where your money goes, what you can safely spend, and whether you are on track.',
  applicationName: 'Pockit',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7f9' },
    { media: '(prefers-color-scheme: dark)', color: '#121316' },
  ],
};

/**
 * Applied before first paint so the theme never flashes. Inline because an external
 * script would necessarily run after the initial render, which is exactly the frame
 * in which the wrong colours would be visible.
 */
const THEME_SCRIPT = `
(function(){try{
  var stored = localStorage.getItem('pockit-theme');
  // Warm cream unless the person has chosen otherwise, as in the app. Dark is one
  // tap away in the sidebar, and that choice is remembered.
  var theme = stored === 'light' || stored === 'dark' ? stored
    : stored === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  // Settings → Accessibility: reduce motion on this site, whatever the device says.
  if (localStorage.getItem('pockit-motion') === 'reduced') document.documentElement.setAttribute('data-motion', 'reduced');
}catch(e){}})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ToastProvider } from '../components/ui/Interactive';
import { AccountProvider } from '../lib/account';
import { getCurrentSession } from '../server/auth/http';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/components.css';
import '../styles/layout.css';
import '../styles/preview.css';
import '../styles/marketing.css';
import '../styles/organizer.css';
import '../styles/collection-flow.css';

export const metadata: Metadata = {
  title: { default: 'Keo: giving together', template: '%s · Keo' },
  description:
    'Collect contributions, track payments and send the money to the right person. Test version on the Stellar test network.',
  applicationName: 'Keo',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F5F1E8',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Only the account id and display name reach the browser; the session token stays HttpOnly.
  const s = await getCurrentSession();
  const account = s ? { id: s.accountId, displayName: s.displayName } : null;
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          href="/fonts/figtree-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/bricolage-grotesque-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <a href="#main" className="k-skip-link">
          Skip to content
        </a>
        <AccountProvider account={account}>
          <ToastProvider>{children}</ToastProvider>
        </AccountProvider>
      </body>
    </html>
  );
}

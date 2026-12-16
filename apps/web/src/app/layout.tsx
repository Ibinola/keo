import type { ReactNode } from 'react';

export const metadata = {
  title: 'Keo',
  description:
    'Group contributions with automatic tracking and recipient-restricted payouts. Testnet only.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: 'system-ui, sans-serif',
          margin: '2rem auto',
          maxWidth: '40rem',
          padding: '0 1rem',
        }}
      >
        {children}
      </body>
    </html>
  );
}

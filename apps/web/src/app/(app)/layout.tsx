import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppChrome } from '../../components/shell/Chrome';

export const metadata: Metadata = { robots: { index: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppChrome>{children}</AppChrome>;
}

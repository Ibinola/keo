import type { ReactNode } from 'react';
import { PublicChrome } from '../../components/shell/Chrome';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <PublicChrome>{children}</PublicChrome>;
}

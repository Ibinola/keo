'use client';

// The signed-in account as the SERVER saw it for this page (id and display name only). Components
// use it to choose between account-backed data and the browser-only demonstration. It is never
// an authorization: every protected read and write is checked again on the server.
import { createContext, useContext, type ReactNode } from 'react';
import { configureDraftStore } from './draft-store';

export interface ClientAccount {
  id: string;
  displayName: string;
}

const Ctx = createContext<ClientAccount | null>(null);

export function AccountProvider({
  account,
  children,
}: {
  account: ClientAccount | null;
  children: ReactNode;
}) {
  // Browser only (module state must never be shared between server requests). Idempotent.
  if (typeof window !== 'undefined') configureDraftStore(account?.id ?? null);
  return <Ctx.Provider value={account}>{children}</Ctx.Provider>;
}

export const useAccount = (): ClientAccount | null => useContext(Ctx);

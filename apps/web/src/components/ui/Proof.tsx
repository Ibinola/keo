// Public Stellar test-network references. Shortened for reading; the link opens the full record.
import { ExternalLink } from 'lucide-react';

const EXPLORER = 'https://stellar.expert/explorer/testnet';

export const shortId = (s: string) => (s.length > 16 ? `${s.slice(0, 6)}…${s.slice(-6)}` : s);

function ProofLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="k-proof-link k-num">
      <span>{children}</span>
      <ExternalLink aria-hidden size={14} />
      <span className="k-sr-only"> (opens Stellar Expert in a new tab)</span>
    </a>
  );
}

export function TxLink({ hash, label = 'View transaction' }: { hash: string; label?: string }) {
  return (
    <ProofLink href={`${EXPLORER}/tx/${hash}`}>
      {label} ({shortId(hash)})
    </ProofLink>
  );
}

export function ContractLink({ id }: { id: string }) {
  return <ProofLink href={`${EXPLORER}/contract/${id}`}>{shortId(id)}</ProofLink>;
}

/** Display names come from Keo. Keep the network address visible even with a name. */
export function ReviewWallet({ name, address }: { name?: string | null; address: string }) {
  return (
    <span style={{ overflowWrap: 'anywhere' }}>
      {name && <bdi style={{ display: 'block' }}>{name}</bdi>}
      <ContractLink id={address} />
    </span>
  );
}

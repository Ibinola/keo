import type { Metadata } from 'next';
import { RecipientInvitation } from '../../../components/chain/ChainSteps';
import { getCurrentSession } from '../../../server/auth/http';

export const metadata: Metadata = {
  title: 'Recipient invitation',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * A real recipient invitation (/invite#<token>). The single-use token stays in the URL fragment,
 * which browsers never send to a server; only its hash is stored.
 */
export default async function Invite() {
  const s = await getCurrentSession();
  return (
    <div className="k-container k-container--narrow" style={{ paddingBlock: 'var(--space-8)' }}>
      <RecipientInvitation signedIn={Boolean(s)} />
    </div>
  );
}

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { UserRound } from 'lucide-react';
import { listCredentials } from '@keo/db';
import { PageHeader } from '../../../components/shell/AppShell';
import { Card, SummaryList } from '../../../components/ui/Display';
import { Disclosure } from '../../../components/ui/Keo';
import { ProfileName, SignOutControls } from '../../../components/auth/ProfileControls';
import { WalletPanel } from '../../../components/chain/ChainSteps';
import { getCurrentSession } from '../../../server/auth/http';
import { getDb } from '../../../server/db';

export const metadata: Metadata = { title: 'Profile' };

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Africa/Lagos',
      }).format(new Date(iso))
    : 'Not yet';

/** The signed-in account. Protected: signed-out visitors are sent to sign in and brought back. */
export default async function Page() {
  const s = await getCurrentSession();
  if (!s) redirect('/sign-in?next=/profile');
  const db = await getDb();
  const passkeys = await listCredentials(db, s.accountId);
  return (
    <>
      <PageHeader
        title="Profile"
        eyebrow="Your Keo account"
        mark={<UserRound size={22} strokeWidth={2.2} />}
        description="Your name, passkeys, test wallet and sign-in."
      />
      <div className="k-stack k-detail" style={{ ['--gap' as string]: 'var(--space-5)' }}>
        <Card className="k-stack">
          <h2 className="k-card-title">Your name</h2>
          <ProfileName initial={s.displayName} />
        </Card>

        <Card className="k-stack">
          <h2 className="k-card-title">Passkeys</h2>
          <ul className="k-plain-list k-divided">
            {passkeys.map((p, i) => (
              <li key={p.id}>
                <SummaryList
                  items={[
                    {
                      term: 'Passkey',
                      detail: `Passkey ${i + 1}${p.synced ? ' (backed up by your password manager)' : ' (this device only)'}`,
                    },
                    { term: 'Added', detail: when(p.createdAt) },
                    { term: 'Last used', detail: when(p.lastUsedAt) },
                    {
                      term: 'Works at',
                      detail: p.rpId === 'localhost' ? 'localhost (local test address)' : p.rpId,
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
          <Disclosure summary="What happens if I lose my passkey?">
            <p>
              Keo cannot recover an account whose passkey is gone in this test version: there is no
              email, phone or support reset yet. A passkey backed up by your password manager can
              come back on a new device; one kept only on this device cannot. Adding a second
              passkey is not available yet.
            </p>
          </Disclosure>
        </Card>

        <Card className="k-stack">
          <h2 className="k-card-title">Test wallet</h2>
          <WalletPanel />
        </Card>

        <Card className="k-stack">
          <h2 className="k-card-title">Sign out</h2>
          <p className="k-muted">
            Signed in since {when(s.authenticatedAt)}. This sign-in ends by {when(s.expiresAt)}, or
            sooner if Keo is not used for three days.
          </p>
          <SignOutControls />
        </Card>
      </div>
    </>
  );
}

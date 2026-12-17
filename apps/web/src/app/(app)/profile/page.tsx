import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getWalletStatus, listCredentials } from '@keo/db';
import { PageHeader } from '../../../components/shell/AppShell';
import { Card, Notice, SummaryList } from '../../../components/ui/Display';
import { Disclosure } from '../../../components/ui/Keo';
import { ProfileName, SignOutControls } from '../../../components/auth/ProfileControls';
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
  const [passkeys, wallet] = await Promise.all([
    listCredentials(db, s.accountId),
    getWalletStatus(db, s.accountId),
  ]);
  return (
    <>
      <PageHeader title="Profile" description="Your name, passkeys and sign-in." />
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-5)' }}>
        <Card className="k-stack">
          <h2 className="k-card-title">Your name</h2>
          <ProfileName initial={s.displayName} />
        </Card>

        <Card className="k-stack">
          <h2 className="k-card-title">Passkeys</h2>
          <ul className="k-stack" style={{ ['--gap' as string]: 'var(--space-3)' }}>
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
                      detail:
                        p.rpId === 'localhost' ? 'This computer’s local test address only' : p.rpId,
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
          <h2 className="k-card-title">Test network wallet</h2>
          {wallet.status === 'deployed' && wallet.address ? (
            <SummaryList items={[{ term: 'Address', detail: wallet.address }]} />
          ) : (
            <Notice tone="neutral" title="Not set up yet">
              Your account will get a Stellar test-network wallet controlled by your passkey in a
              later step. It has not been created, so it has no address yet, and nothing has been
              sent or signed. Signing in never approves a payment.
            </Notice>
          )}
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

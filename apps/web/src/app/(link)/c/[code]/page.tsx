import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { KeoLogo } from '../../../../components/brand/Logo';
import { Card } from '../../../../components/ui/Display';
import { DemoLabel, LockedTerms, TestnetBanner } from '../../../../components/ui/Keo';
import { EstimatedAmount } from '../../../../components/ui/Money';
import { PreviewNotice } from '../../../../components/shell/PreviewPage';
import { LocalPublic } from '../../../../components/organizer/LocalPublic';
import { DEMO_LINK_CODE, weddingDemo } from '../../../../lib/demo';

export const metadata: Metadata = { title: 'Collection (demo)', robots: { index: false } };

/**
 * Contribution link shell: opens without app navigation or sign-in, so a visitor arriving from
 * WhatsApp can understand the collection first. Shows only the public projection (totals).
 */
export default async function ContributionLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const local = /^new-[a-z0-9]{6,24}$/.test(code);
  if (code !== DEMO_LINK_CODE && !local) notFound();
  const d = weddingDemo();
  const pub = d.roles.public;
  return (
    <>
      <TestnetBanner />
      <div className="k-container k-container--narrow">
        <header className="k-linkshell__bar">
          <Link href="/" aria-label="Keo home">
            <KeoLogo height={28} title={null} />
          </Link>
          <DemoLabel />
        </header>
        <main id="main" className="k-linkshell__main k-stack" tabIndex={-1}>
          {local ? (
            <LocalPublic code={code} />
          ) : (
            <>
              <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
                <p className="k-eyebrow">You have been invited to contribute</p>
                <h1>{d.title}</h1>
                <p className="k-muted">
                  Organized by {d.organizer}. The money goes to {d.recipient}.
                </p>
              </div>
              <Card className="k-stack">
                <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-1)' }}>
                  <h2 className="k-invite__ask">Contribute {d.minimumEstimates.NGN} or more</h2>
                  <p className="k-muted">
                    You can give more if you&apos;d like. Exact minimum: {d.minimum}.
                  </p>
                </div>
                <EstimatedAmount
                  caption="Collected so far"
                  estimate={pub.collectedEstimates.NGN}
                  settlement={pub.collected}
                  currency="NGN"
                  size="lg"
                />
                <p className="k-small k-muted k-num">
                  {pub.payments} payments so far · closes {d.closes}
                </p>
                <LockedTerms recipient={d.recipient} />
              </Card>
              <PreviewNotice>
                This is a demo link built from synthetic data. Joining and paying arrive in a later
                build. <Link href="/demo">Explore the full demo</Link>.
              </PreviewNotice>
            </>
          )}
        </main>
      </div>
    </>
  );
}

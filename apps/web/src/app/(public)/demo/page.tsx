import type { Metadata } from 'next';
import Link from 'next/link';
import { CollectionOverview } from '../../../components/compositions/CollectionOverview';
import { Avatar } from '../../../components/ui/Display';
import { DemoLabel } from '../../../components/ui/Keo';
import { DEMO_LINK_CODE, ROLE_VIEWER, weddingDemo } from '../../../lib/demo';
import { DEMO_ROLES, demoRole } from '../../../lib/viewers';

export const metadata: Metadata = {
  title: 'Demo: Nafiu’s wedding',
  description:
    'Explore a Keo collection as the organizer, recipient, a contributor or a visitor. Synthetic data; nothing is sent.',
};

/** Customer-facing demo: the synthetic wedding from four perspectives, selected by ?as=. */
export default async function Demo({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await searchParams;
  const current = demoRole(as);
  const viewer = ROLE_VIEWER[current.role];
  return (
    <div className="k-container k-demo">
      <div className="k-demo__intro">
        <div className="k-row" style={{ ['--gap' as string]: 'var(--space-2)' }}>
          <DemoLabel>Demo · made-up data</DemoLabel>
        </div>
        <h1 className="k-demo__title">Explore Nafiu&apos;s wedding</h1>
        <p className="k-muted">
          Switch perspective to see what each person sees. The figures come from Keo&apos;s shared
          accounting rules applied to a made-up group of 20. Nothing here sends money.
        </p>
      </div>
      <nav aria-label="Demo perspective" className="k-demo__roles">
        <ul>
          {DEMO_ROLES.map((r) => (
            <li key={r.role}>
              <Link
                href={`/demo?as=${r.role}`}
                scroll={false}
                className="k-demo__role"
                aria-current={r.role === current.role ? 'page' : undefined}
              >
                {r.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <p className="k-demo__viewer" aria-live="polite">
        {viewer ? (
          <>
            <Avatar name={viewer.name} size="sm" decorative />
            <span>
              Viewing as <strong>{viewer.name}</strong>, {viewer.role.toLowerCase()} (demo, not
              signed in). {current.blurb}
            </span>
          </>
        ) : (
          <span>
            Viewing as a <strong>visitor</strong>: nobody is signed in. {current.blurb}
          </span>
        )}
      </p>
      <CollectionOverview data={weddingDemo()} role={current.role} linkCode={DEMO_LINK_CODE} />
    </div>
  );
}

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
        <DemoLabel>Simulated · made-up data</DemoLabel>
        <h1 className="k-demo__title">See one collection as four different people</h1>
        <p className="k-muted">
          Nafiu&apos;s wedding has 20 made-up members. Pick who you are and see what changes. These
          figures stay the same; to add a payment of your own,{' '}
          <Link href="/c/demo-wedding">contribute to the wedding</Link>.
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
              <strong>
                You are {viewer.name}, {viewer.role === 'Contributor' ? 'a' : 'the'}{' '}
                {viewer.role.toLowerCase()}.
              </strong>{' '}
              {current.blurb}
            </span>
          </>
        ) : (
          <span>
            <strong>You are a visitor with the link.</strong> {current.blurb}
          </span>
        )}
      </p>
      <CollectionOverview data={weddingDemo()} role={current.role} linkCode={DEMO_LINK_CODE} />
    </div>
  );
}

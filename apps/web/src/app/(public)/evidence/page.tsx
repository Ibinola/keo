import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { LinkButton } from '../../../components/ui/Button';
import { Card, Notice, SummaryList } from '../../../components/ui/Display';
import { Disclosure } from '../../../components/ui/Keo';
import { ContractLink, TxLink } from '../../../components/ui/Proof';
import { SourceLabel } from '../../../components/ui/SourceLabel';
import { RECORDED_FACTORY, replaySteps, STORIES, stepIndex } from '../../../lib/replay';

export const metadata: Metadata = {
  title: 'Testnet transactions',
  description:
    'Eight confirmed Stellar Testnet transactions from Keo, in order, each linked to a public explorer.',
};

/** Recorded replay. Every step has its own address (?step=1 to 8) and works without JavaScript. */
export default async function Evidence({
  searchParams,
}: {
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const steps = replaySteps();
  const at = stepIndex((await searchParams).step, steps.length);
  const step = steps[at]!;
  const story = STORIES[step.story]!;
  const next = steps[at + 1];
  const href = (i: number) => `/evidence?step=${i + 1}`;
  return (
    <div className="k-container k-demo k-replay">
      <div className="k-demo__intro">
        <div>
          <SourceLabel source="recorded" />
        </div>
        <h1 className="k-demo__title">Eight transactions, three collections</h1>
        <p className="k-muted">
          These payments and payouts were made with Keo on the Stellar test network between 20 and
          22 December 2026. This is a recording: nothing here signs, sends or checks the network,
          and nothing you do in the practice run creates a transaction.
        </p>
      </div>

      <nav aria-label="Collections in this recording" className="k-demo__roles k-replay__stories">
        <ul>
          {STORIES.map((s, i) => (
            <li key={s.title}>
              <Link
                href={href(steps.findIndex((x) => x.story === i))}
                scroll={false}
                className="k-demo__role"
                aria-current={i === step.story ? 'true' : undefined}
              >
                {s.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <Card className="k-stack k-replay__step">
        <div aria-live="polite" className="k-stack k-tight">
          <p className="k-small k-muted">
            Step {at + 1} of {steps.length}. {story.about}.
          </p>
          <h2>{step.title}</h2>
          <p>{step.body}</p>
          <p className="k-replay__path">
            <span>{step.path}</span>
            {step.amount && <strong className="k-num">{step.amount}</strong>}
          </p>
        </div>
        <SummaryList
          items={[
            { term: 'Transaction', detail: <TxLink hash={step.hash} label="Open in explorer" /> },
            { term: 'Confirmed', detail: step.when },
            { term: 'Ledger', detail: step.ledger.toLocaleString('en-GB') },
            { term: 'Approved by wallet', detail: <ContractLink id={step.wallet} /> },
            ...step.facts,
          ]}
        />
        <Disclosure summary="Technical details">
          <div className="k-stack">
            <SummaryList
              items={[
                { term: 'Full hash', detail: <span className="k-break">{step.hash}</span> },
                { term: 'Contract', detail: <ContractLink id={step.contract} /> },
                { term: 'Function', detail: <code>{step.call}</code> },
              ]}
            />
            <div>
              <p className="k-small k-muted" id="events-label">
                Events recorded in this transaction
              </p>
              <pre
                className="k-replay__events"
                tabIndex={0}
                role="region"
                aria-labelledby="events-label"
              >
                {step.events}
              </pre>
            </div>
          </div>
        </Disclosure>
        <nav aria-label="Steps" className="k-replay__nav">
          {at > 0 ? (
            <LinkButton href={href(at - 1)} scroll={false} variant="outline" icon={ArrowLeft}>
              Back
            </LinkButton>
          ) : (
            <span />
          )}
          {next ? (
            <LinkButton href={href(at + 1)} scroll={false} iconEnd={ArrowRight}>
              {next.story === step.story ? 'Next' : 'Next collection'}
            </LinkButton>
          ) : (
            <LinkButton href={href(0)} scroll={false}>
              Start again
            </LinkButton>
          )}
        </nav>
      </Card>

      <section className="k-stack" aria-labelledby="all-title">
        <h2 id="all-title">All eight transactions</h2>
        <ol className="k-replay__all">
          {steps.map((s, i) => (
            <li key={s.hash}>
              <Link href={href(i)} aria-current={i === at ? 'step' : undefined}>
                {s.title}
              </Link>
              <TxLink hash={s.hash} label="Explorer" />
            </li>
          ))}
        </ol>
      </section>

      <section className="k-stack" aria-labelledby="check-title">
        <div>
          <SourceLabel source="live" />
        </div>
        <h2 id="check-title">Check it yourself</h2>
        <p>
          The explorer links open Stellar Expert, a public service that has no connection to Keo.
          From a copy of the repository, this command asks the test network about all eight again.
          It needs internet but no keys, and it never sends anything:
        </p>
        <pre className="k-replay__cmd">npm run verify:replay</pre>
        <p className="k-muted">
          It says which records were confirmed live, when, and by which service. If the network
          cannot be reached it reports them as unavailable, not as confirmed. Keo’s factory{' '}
          <ContractLink id={RECORDED_FACTORY} /> has its own check: npm run verify:deployment.
        </p>
        <Notice tone="neutral" title="How long the evidence lasts">
          Stellar resets its test network from time to time, which removes all transactions. After
          the next reset the explorer links will stop working. The saved copy can still be checked
          for changes, but it cannot prove by itself that the network included it.
        </Notice>
        <p className="k-small k-muted">
          Names come from Keo; the network only knows wallet addresses. The recording and its
          checker were prepared by Codex and are stored in the repository under evidence/replay.
        </p>
      </section>
    </div>
  );
}

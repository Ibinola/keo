import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import {
  CIRCLE_TESTNET_USDC,
  DEMO_RATE_LABEL,
  DISPLAY_CURRENCIES,
  TX_STATUSES,
  assetLabel,
  type CollectionType,
  type MemberStatus,
} from '@keo/shared';
import { KeoAppIcon, KeoLogo, KeoSymbol } from '../../components/brand/Logo';
import {
  ButtonSpecimens,
  ChoiceSpecimens,
  CompositionPreview,
  FeedbackSpecimens,
  FormSpecimens,
  NavigationPreviews,
} from '../../components/design/Interactive';
import {
  Amount,
  Avatar,
  AvatarGroup,
  Card,
  ProgressBar,
  StatusBadge,
} from '../../components/ui/Display';
import {
  ContributionProgress,
  DemoLabel,
  Disclosure,
  LockedTerms,
  Receipt,
  TestnetBanner,
  TxStatusRow,
} from '../../components/ui/Keo';
import { Skeleton } from '../../components/ui/States';
import { KEOTEST_PREVIEW_ASSET, DEMO_LINK_CODE, weddingDemo } from '../../lib/demo';
import { designPreviewEnabled } from '../../lib/flags';
import { CURRENCY_NAMES, memberStatusView, TYPE_COPY } from '../../lib/present';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Design preview (internal)',
  robots: { index: false, follow: false },
};

const SECTIONS = [
  ['brand', 'Brand'],
  ['colour', 'Colour'],
  ['type', 'Typography'],
  ['controls', 'Controls'],
  ['forms', 'Forms'],
  ['choices', 'Choices'],
  ['money', 'Money'],
  ['progress', 'Progress'],
  ['transactions', 'Transactions'],
  ['feedback', 'Feedback'],
  ['receipts', 'Receipts'],
  ['navigation', 'Navigation'],
  ['composition', 'Composition'],
] as const;

const SWATCHES = [
  ['Forest green', '#0E3B2C', 'Brand surfaces, headings on mint', '#F5F1E8'],
  ['Leaf green', '#17513D', 'Primary actions. White text', '#FFFFFF'],
  ['Soft mint', '#E5F4EC', 'Selected and success backgrounds', '#0E3B2C'],
  ['Cream', '#F5F1E8', 'Page background', '#15211B'],
  ['White', '#FFFFFF', 'Cards and inputs', '#15211B'],
  ['Golden amber', '#E3A53B', 'Accent fills only. Dark text', '#15211B'],
  ['Charcoal', '#15211B', 'Body text on cream', '#F5F1E8'],
  ['Muted green-grey', '#56635B', 'Secondary text on cream', '#FFFFFF'],
  ['Soft border', '#DEDACE', 'Decorative dividers only', '#15211B'],
  ['Control border', '#78867D', 'Input edges on white', '#15211B'],
  ['Amber text', '#8A5A0B', 'Warning text on its tint', '#FFFFFF'],
  ['Danger', '#B3261E', 'Error text on white', '#FFFFFF'],
] as const;

const STATUS_EXAMPLES: [CollectionType, MemberStatus[]][] = [
  ['fixed', ['awaiting', 'partial', 'complete', 'excessive']],
  ['minimum', ['awaiting', 'below-minimum', 'complete']],
  ['flexible', ['awaiting', 'contributed']],
];

export default function DesignPreview() {
  if (!designPreviewEnabled()) notFound();
  const d = weddingDemo();
  const org = d.roles.organizer;

  return (
    <div className="k-design">
      <TestnetBanner />
      <div className="k-design__top">
        <div className="k-container">
          <div className="k-design__top-inner">
            <Link href="/" aria-label="Keo home">
              <KeoLogo height={28} title={null} />
            </Link>
            <span className="k-eyebrow">Design preview · internal</span>
          </div>
          <nav aria-label="Design sections">
            <ul className="k-design__toc">
              {SECTIONS.map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`}>{label}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>

      <main id="main" className="k-container" tabIndex={-1}>
        <div className="k-design__intro">
          <DemoLabel>Internal review page. Synthetic data only.</DemoLabel>
          <h1>Keo design system</h1>
          <p className="k-muted" style={{ maxWidth: '44rem' }}>
            Brand identity, tokens, components and navigation for review before the homepage and
            customer journeys are built. All figures come from the synthetic wedding fixture via the
            shared accounting code. Nothing on this page is a real payment.
          </p>
        </div>

        <Section
          id="brand"
          title="Brand identity"
          lead="D3b pairs the original open circle with a plain lowercase wordmark. One gold dot represents the gift. Giving together."
        >
          <div className="k-design__grid">
            <Specimen label="Horizontal logo, on ivory">
              <div className="k-design__tile k-design__tile--ivory">
                <KeoLogo height={56} />
              </div>
            </Specimen>
            <Specimen label="Horizontal logo, on white">
              <div className="k-design__tile">
                <KeoLogo height={56} />
              </div>
            </Specimen>
            <Specimen label="On dark surface">
              <div className="k-design__tile k-design__tile--dark">
                <KeoLogo height={56} tone="on-dark" />
              </div>
            </Specimen>
            <Specimen label="Monochrome (currentColor)">
              <div className="k-design__tile k-design__tile--mint" style={{ color: '#0E3B2C' }}>
                <KeoLogo height={56} tone="mono" />
              </div>
            </Specimen>
            <Specimen label="Monochrome on dark">
              <div className="k-design__tile k-design__tile--dark" style={{ color: '#FFFFFF' }}>
                <KeoLogo height={56} tone="mono" />
              </div>
            </Specimen>
            <Specimen label="Symbol: colour, on dark, mono">
              <div className="k-design__tile">
                <div className="k-design__sizes">
                  <KeoSymbol height={56} title="Symbol" />
                  <span className="k-design__tile k-design__tile--dark" style={{ padding: 8 }}>
                    <KeoSymbol height={56} tone="on-dark" title="Symbol on dark" />
                  </span>
                  <KeoSymbol height={56} tone="mono" title="Monochrome symbol" />
                </div>
              </div>
            </Specimen>
          </div>
          <div className="k-design__grid">
            <Specimen label="Symbol sizes: 64, 48, 32, 24 px">
              <div className="k-design__tile">
                <div className="k-design__sizes">
                  {[64, 48, 32, 24].map((s) => (
                    <KeoSymbol key={s} height={s} title={`Keo symbol at ${s} pixels`} />
                  ))}
                </div>
              </div>
            </Specimen>
            <Specimen label="App icon and favicon">
              <div className="k-design__tile">
                <div className="k-design__sizes">
                  <KeoAppIcon height={64} />
                  <KeoAppIcon height={32} />
                  <KeoAppIcon height={24} title="App icon at 24 pixels, favicon cut" />
                  <KeoAppIcon height={16} title="Favicon at 16 pixels" />
                </div>
              </div>
            </Specimen>
            <Specimen label="Clear space: half the height of the o on every side">
              <div className="k-design__tile">
                <span className="k-design__clearspace">
                  <KeoLogo height={48} />
                </span>
              </div>
            </Specimen>
          </div>
          <Card>
            <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
              <h3>Usage</h3>
              <p className="k-small k-muted">
                Use the full logo at 24 px tall or larger. Compact spaces use the standalone circle.
                Keep half the height of the o clear on each side. Use the dedicated spinner for
                loading. Source SVGs are in <code>apps/web/public/brand/</code> (run{' '}
                <code>npm run brand:svgs</code> after changing <code>Logo.tsx</code>); the favicon
                is <code>src/app/icon.svg</code>.
              </p>
              <p className="k-small k-muted">
                Name (approved, from the product document): Keo, said KEH-oh, a brand choice
                inspired by the words for gift in Hausa (Kyauta), Yorùbá (Ẹ̀bùn) and Igbo (Onyinye).
              </p>
            </div>
          </Card>
        </Section>

        <Section
          id="colour"
          title="Colour"
          lead="Restrained palette from the brief, plus four supporting values added for accessible borders, warnings and errors. Ratios are WCAG contrast against the surface named."
        >
          <div className="k-design__grid">
            {SWATCHES.map(([name, hex, use, fg]) => (
              <div key={hex} className="k-swatch">
                <span
                  className="k-swatch__chip"
                  style={
                    // Border colours are shown as borders: text on them is not a supported use
                    // (charcoal on #78867D is only).
                    name.endsWith('border')
                      ? { background: '#FFFFFF', color: fg, boxShadow: `inset 0 0 0 3px ${hex}` }
                      : { background: hex, color: fg }
                  }
                >
                  Aa
                </span>
                <span className="k-swatch__meta">
                  <span className="k-swatch__name">{name}</span>
                  <code>{hex}</code>
                  <span className="k-muted">{use}</span>
                </span>
              </div>
            ))}
          </div>
          <div className="k-row">
            <StatusBadge tone="success">Success</StatusBadge>
            <StatusBadge tone="warning">Warning</StatusBadge>
            <StatusBadge tone="danger">Danger</StatusBadge>
            <StatusBadge tone="info">Information</StatusBadge>
            <StatusBadge tone="neutral">Neutral</StatusBadge>
            <StatusBadge tone="brand">Brand</StatusBadge>
          </div>
        </Section>

        <Section
          id="type"
          title="Typography"
          lead="Bricolage Grotesque for headings, Figtree for body, controls and money. Both bundled locally under the SIL Open Font License; no font service is contacted."
        >
          <Card>
            <div className="k-type-row">
              <span className="k-design__label">Heading 1 · Bricolage Grotesque 700 · 30/36</span>
              <h2 style={{ fontSize: 'var(--text-3xl)' }}>Giving together.</h2>
            </div>
            <div className="k-type-row">
              <span className="k-design__label">Heading 2 · Bricolage Grotesque 700 · 20</span>
              <h2>Who has paid</h2>
            </div>
            <div className="k-type-row">
              <span className="k-design__label">Body · Figtree 400 · 16/24</span>
              <p>Collect contributions, track payments and send the money to the right person.</p>
            </div>
            <div className="k-type-row">
              <span className="k-design__label">Small · Figtree 400 · 14</span>
              <p className="k-small k-muted">Estimates use a labelled demo rate.</p>
            </div>
            <div className="k-type-row">
              <span className="k-design__label">
                Figures · Bricolage Grotesque 800, tabular numerals
              </span>
              <p className="k-amount-display__value k-num" style={{ fontSize: 'var(--text-3xl)' }}>
                {DISPLAY_CURRENCIES.map((c) => org.collectedEstimates[c]).join(' · ')}
              </p>
              <p className="k-num">
                111,111.11
                <br />
                888,888.88
              </p>
            </div>
            <div className="k-type-row">
              <span className="k-design__label">Character coverage</span>
              <p>
                ₦ £ € $ · Yorùbá: Ẹ̀bùn, ọmọ, ṣé · Igbo: Onyinye, ị ọ ụ ṅ · Hausa: ɓ ɗ ƙ ƴ, Kyauta
              </p>
            </div>
          </Card>
        </Section>

        <Section
          id="controls"
          title="Buttons and icon buttons"
          lead="Five variants, two sizes. Hover, pressed, focus (Tab to see the ring), disabled and loading states are live. Icon buttons always carry an accessible name."
        >
          <ButtonSpecimens />
        </Section>

        <Section
          id="forms"
          title="Fields and validation"
          lead="Errors are linked to their field and announced. Amount entry uses the shared strict parser: 1,50 is refused rather than read as 150."
        >
          <FormSpecimens />
        </Section>

        <Section
          id="choices"
          title="Contribution type, segmented control and tabs"
          lead="Fixed, Minimum and Flexible as radio cards; Minimum is the default. All are native radio groups underneath."
        >
          <ChoiceSpecimens />
        </Section>

        <Section
          id="money"
          title="Money displays"
          lead={`Settlement amounts are exact. Local figures are always labelled as estimates. Rates: ${DEMO_RATE_LABEL.toLowerCase()}.`}
        >
          <div className="k-design__grid">
            {DISPLAY_CURRENCIES.map((c) => (
              <Card key={c}>
                <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-4)' }}>
                  <span className="k-design__label">{CURRENCY_NAMES[c]}</span>
                  <Amount
                    label="Collected so far"
                    estimate={org.collectedEstimates[c]}
                    settlement={`Exact: ${org.collected}`}
                  />
                  <Amount
                    size="md"
                    label="Minimum each"
                    estimate={d.minimumEstimates[c]}
                    settlement={`Exact: ${d.minimum}`}
                  />
                </div>
              </Card>
            ))}
          </div>
          <div className="k-row">
            <StatusBadge tone="brand">
              {assetLabel(CIRCLE_TESTNET_USDC)}: Circle testnet USDC
            </StatusBadge>
            <StatusBadge tone="warning">
              {assetLabel(KEOTEST_PREVIEW_ASSET)}: never called USDC
            </StatusBadge>
          </div>
          <Card className="k-stack">
            <span className="k-design__label">Collected, released and remaining stay separate</span>
            <div className="k-design__grid">
              <Amount
                size="md"
                label="Collected"
                estimate={org.collectedEstimates.NGN}
                settlement={org.collected}
              />
              <Amount
                size="md"
                label="Released"
                estimate={org.releasedEstimates.NGN}
                settlement={org.released}
              />
              <Amount
                size="md"
                label="Remaining in the collection"
                estimate={org.heldEstimates.NGN}
                settlement={org.held}
              />
            </div>
          </Card>
        </Section>

        <Section
          id="progress"
          title="Progress and member status"
          lead="Minimum completion and participation are different measures and are never merged. No goal is set in this example; a goal never blocks release."
        >
          <div className="k-design__grid k-design__grid--wide">
            <Card className="k-stack">
              <h3 className="k-overview__card-title">{d.title}</h3>
              <ContributionProgress
                meeting={d.meeting}
                contributors={d.contributors}
                expected={d.expected}
                ruleCompletionBps={d.ruleCompletionBps}
                ruleCompletion={d.ruleCompletion}
                participationBps={d.participationBps}
                participation={d.participation}
              />
              <p className="k-small k-muted">
                {d.meeting} met the minimum ({d.ruleCompletion}). {d.contributors} have contributed
                ({d.participation}). {d.belowMinimum} below the minimum, {d.awaiting} not yet.{' '}
                {d.payments} payments in total.
              </p>
              <span className="k-design__label">
                Optional goal (example of 128%, informational)
              </span>
              <ProgressBar
                bps={12800}
                label="Goal progress"
                valueText="128% of the goal, a target only"
                tone="neutral"
              />
            </Card>
            <Card className="k-stack">
              <span className="k-design__label">Status badges by type</span>
              {STATUS_EXAMPLES.map(([type, statuses]) => (
                <div key={type} className="k-row" style={{ ['--gap' as string]: 'var(--space-2)' }}>
                  <span className="k-small" style={{ minWidth: '4.5rem', fontWeight: 600 }}>
                    {TYPE_COPY[type].name}
                  </span>
                  {statuses.map((s) => {
                    const v = memberStatusView(type, s);
                    return (
                      <StatusBadge key={s} tone={v.tone}>
                        {v.label}
                      </StatusBadge>
                    );
                  })}
                </div>
              ))}
              <span className="k-design__label">Avatars and long names</span>
              <div className="k-row">
                <Avatar name="Obinna" />
                <Avatar name="Hauwa" />
                <Avatar name="Ẹ̀bùn Ọlọ́run" />
                <AvatarGroup names={d.memberNames} max={4} />
              </div>
              <ul className="k-list">
                <li className="k-list__item">
                  <Avatar name="Oluwatimilehin Chukwuemeka-Abdullahi" decorative />
                  <span className="k-list__main">
                    <span className="k-list__title">
                      Oluwatimilehin Chukwuemeka-Abdullahi Babangida
                    </span>
                    <span className="k-list__meta">Long-name test (fictional)</span>
                  </span>
                  <span className="k-list__end">
                    <span className="k-num">{d.minimumEstimates.NGN}</span>
                    <StatusBadge tone="success">Reached the minimum</StatusBadge>
                  </span>
                </li>
              </ul>
            </Card>
          </div>
        </Section>

        <Section
          id="transactions"
          title="Transaction states"
          lead="Plain language for every state. Uncertain is shown as a warning with a clear instruction, never as success."
        >
          <div className="k-design__grid k-design__grid--wide">
            {TX_STATUSES.map((s) => (
              <TxStatusRow key={s} status={s} what={`Contribution (${s.replaceAll('_', ' ')})`} />
            ))}
          </div>
        </Section>

        <Section
          id="feedback"
          title="Alerts, dialogs, toasts and states"
          lead="Toasts use one polite live region. The dialog is a native modal: focus is trapped, Escape closes, focus returns."
        >
          <FeedbackSpecimens linkCode={DEMO_LINK_CODE} />
          <Card className="k-stack">
            <span className="k-design__label">
              Skeleton shapes keep the final layout size (no shift)
            </span>
            <Skeleton width="40%" />
            <Skeleton width="65%" height="1.75rem" />
            <Skeleton height="0.5rem" radius="999px" />
          </Card>
        </Section>

        <Section
          id="receipts"
          title="Confirmation, receipt and disclosure"
          lead="Summaries read top to bottom with the exact amount emphasised. Technical proof stays one tap away."
        >
          <div className="k-design__grid k-design__grid--wide">
            <Receipt
              title="Check before you pay (demo)"
              rows={[
                { term: 'Collection', detail: d.title },
                { term: 'Goes to', detail: `${d.recipient} (accepted recipient)` },
                { term: 'You pay', detail: d.minimum, emphasis: true },
                { term: 'About', detail: `${d.minimumEstimates.NGN} (estimate)` },
                { term: 'Network fee', detail: 'Covered by Keo' },
              ]}
              footer={<LockedTerms recipient={d.recipient} />}
            />
            <Receipt
              title="Receipt (synthetic example)"
              rows={[
                { term: 'Status', detail: <StatusBadge tone="success">Confirmed</StatusBadge> },
                { term: 'Paid by', detail: `${d.receipt.name}'s member number` },
                { term: 'Amount', detail: d.receipt.amount, emphasis: true },
                { term: 'About', detail: `${d.receipt.estimate} (estimate)` },
              ]}
              footer={
                <Disclosure summary="Technical details">
                  <p className="k-small">
                    Synthetic example: there is no transaction hash to show. Real receipts will link
                    to the Stellar test network explorer.
                  </p>
                </Disclosure>
              }
            />
            <Card>
              <h3 className="k-overview__card-title">FAQ disclosure</h3>
              <Disclosure summary="Can I pay in naira?">
                <p>
                  Not yet. Naira amounts are estimates. Keo does not take bank or card payments.
                </p>
              </Disclosure>
              <Disclosure summary="Does the goal have to be reached?">
                <p>No. A goal is a target only and never blocks release.</p>
              </Disclosure>
            </Card>
          </div>
        </Section>

        <Section
          id="navigation"
          title="Navigation"
          lead="Public pages and the app use separate layouts. Contribution links (for example /c/demo-wedding) open without app navigation."
        >
          <NavigationPreviews />
          <p className="k-small">
            Live routes: <Link href="/">/</Link> · <Link href="/how-it-works">/how-it-works</Link> ·{' '}
            <Link href="/faq">/faq</Link> · <Link href="/sign-in">/sign-in</Link> ·{' '}
            <Link href="/home">/home</Link> · <Link href="/collections">/collections</Link> ·{' '}
            <Link href="/create">/create</Link> · <Link href="/activity">/activity</Link> ·{' '}
            <Link href="/profile">/profile</Link> ·{' '}
            <Link href={`/c/${DEMO_LINK_CODE}`}>/c/{DEMO_LINK_CODE}</Link>
          </p>
        </Section>

        <Section
          id="composition"
          title="Collection overview composition"
          lead="How the product will feel: the synthetic wedding as a mobile screen and its desktop equivalent. Switch roles to see privacy-safe views. The release action is simulated."
        >
          <CompositionPreview data={d} linkCode={DEMO_LINK_CODE} />
        </Section>
      </main>
    </div>
  );
}

function Section({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="k-design__section" aria-labelledby={`${id}-title`}>
      <div className="k-design__section-head">
        <h2 id={`${id}-title`}>{title}</h2>
        <p>{lead}</p>
      </div>
      {children}
    </section>
  );
}

function Specimen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="k-design__specimen">
      <span className="k-design__label">{label}</span>
      {children}
    </div>
  );
}

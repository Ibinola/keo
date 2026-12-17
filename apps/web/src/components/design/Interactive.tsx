'use client';

// Interactive specimens for the internal /design preview. Everything here is demonstration only.
import { useState } from 'react';
import {
  Bell,
  CircleDollarSign,
  HandCoins,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  DISPLAY_CURRENCIES,
  type CollectionType,
  type DisplayCurrency,
  type Role,
} from '@keo/shared';
import type { DemoCollection } from '../../lib/demo';
import { ROLE_VIEWER } from '../../lib/viewers';
import { CURRENCY_NAMES, TYPE_COPY } from '../../lib/present';
import { CollectionOverview } from '../compositions/CollectionOverview';
import { AppShell, PageHeader } from '../shell/AppShell';
import { PlaceholderBlock } from '../shell/PreviewPage';
import { PublicHeader } from '../shell/PublicHeader';
import { Button, IconButton } from '../ui/Button';
import { RadioCards, Segmented } from '../ui/Choice';
import { Notice } from '../ui/Display';
import { AmountField, Checkbox, SelectField, TextField } from '../ui/Field';
import { CopyField, ShareButton, Sheet, Tabs, useToast } from '../ui/Interactive';
import { TestnetBanner } from '../ui/Keo';
import { LoadingCard, StatePanel } from '../ui/States';
import { useShareUrl } from '../ui/useShareUrl';

export function ButtonSpecimens() {
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  return (
    <div className="k-stack">
      <div className="k-row">
        <Button onClick={() => toast('Primary pressed')}>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive" icon={Trash2}>
          Delete draft
        </Button>
      </div>
      <div className="k-row">
        <Button size="sm" icon={Plus}>
          Small with icon
        </Button>
        <Button disabled>Disabled</Button>
        <Button
          loading={loading}
          loadingLabel="Saving"
          onClick={() => {
            setLoading(true);
            window.setTimeout(() => {
              setLoading(false);
              toast('Saved (demo)');
            }, 1500);
          }}
        >
          Press to see loading
        </Button>
      </div>
      <div className="k-row">
        <IconButton icon={Search} label="Search" />
        <IconButton icon={Bell} label="Notifications" variant="outline" />
        <IconButton icon={Settings} label="Settings" variant="secondary" />
        <IconButton icon={Users} label="Members (disabled)" disabled />
      </div>
    </div>
  );
}

export function FormSpecimens() {
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  const [agree, setAgree] = useState(false);
  return (
    <div className="k-design__grid k-design__grid--wide">
      <div className="k-stack">
        <TextField label="Collection name" defaultValue="Nafiu's Wedding" maxLength={80} />
        <TextField
          label="Recipient's name"
          hint="The person who will receive the money."
          defaultValue=""
          error="Enter the recipient's name."
        />
        <TextField label="Note to members" optional placeholder="For example: thank you all" />
        <SelectField
          label="Display currency"
          hint="Changes how amounts are shown to you. It never changes what anyone pays."
          value={currency}
          onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
          options={DISPLAY_CURRENCIES.map((c) => ({
            value: c,
            label: `${CURRENCY_NAMES[c]} (${c})`,
          }))}
        />
        <Checkbox
          label="I understand this is a test version"
          hint="No real money moves on the Stellar test network."
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
        />
      </div>
      <div className="k-stack">
        <AmountField
          key={currency}
          label={`Minimum amount in ${CURRENCY_NAMES[currency].toLowerCase()}`}
          currency={currency}
          defaultValue={currency === 'NGN' ? '2,000' : ''}
          hint="Try 2,000.50, 1,50 or 0. Validation uses the shared strict parser."
          showSettlement
        />
        <AmountField
          label="Amount with an error state"
          currency="GBP"
          defaultValue="1,50"
          validateOnMount
        />
        <Notice tone="info">
          Typed amounts are converted once, at a labelled demo rate. The settlement amount is fixed
          when the collection opens.
        </Notice>
      </div>
    </div>
  );
}

const TYPE_ICONS = { fixed: CircleDollarSign, minimum: HandCoins, flexible: Sparkles } as const;

export function ChoiceSpecimens() {
  const [type, setType] = useState<CollectionType>('minimum');
  const [view, setView] = useState('list');
  return (
    <div className="k-design__grid k-design__grid--wide">
      <RadioCards
        legend="Contribution type"
        value={type}
        onChange={setType}
        options={(['fixed', 'minimum', 'flexible'] as const).map((t) => ({
          value: t,
          label: TYPE_COPY[t].name,
          icon: TYPE_ICONS[t],
          badge: t === 'minimum' ? 'Default' : undefined,
          description: (
            <>
              {TYPE_COPY[t].rule} {TYPE_COPY[t].example}
            </>
          ),
        }))}
      />
      <div className="k-stack">
        <Segmented
          legend="Member view"
          hideLegend={false}
          value={view}
          onChange={setView}
          options={[
            { value: 'list', label: 'List' },
            { value: 'table', label: 'Table' },
            { value: 'summary', label: 'Summary' },
          ]}
        />
        <p className="k-small k-muted">
          Selected type: <strong>{TYPE_COPY[type].name}</strong>. Use arrow keys inside each group;
          Tab moves between groups.
        </p>
        <Tabs
          label="Example tabs"
          tabs={[
            { id: 'one', label: 'Overview', content: <p>Overview panel content.</p> },
            { id: 'two', label: 'Members', content: <p>Members panel content.</p> },
            { id: 'three', label: 'Activity', content: <p>Activity panel content.</p> },
          ]}
        />
      </div>
    </div>
  );
}

export function FeedbackSpecimens({ linkCode }: { linkCode: string }) {
  const shareUrl = useShareUrl(linkCode).url;
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <div className="k-design__grid k-design__grid--wide">
      <div className="k-stack">
        <Notice tone="info" title="Information">
          Amounts in your currency are estimates at a demo rate.
        </Notice>
        <Notice tone="success" title="Recipient accepted">
          Nafiu accepted. You can now open the collection.
        </Notice>
        <Notice tone="warning" title="Taking longer than usual">
          We are still checking. Please do not pay again.
        </Notice>
        <Notice tone="danger" title="Did not go through">
          Nothing was sent. You can try again.
        </Notice>
        <div className="k-row">
          <Button variant="outline" onClick={() => setOpen(true)}>
            Open dialog / bottom sheet
          </Button>
          <Button variant="outline" onClick={() => toast('Link copied')}>
            Show a toast
          </Button>
          <Button
            variant="outline"
            onClick={() => toast('Could not copy. Select the link and copy it.', 'warning')}
          >
            Warning toast
          </Button>
        </div>
        <CopyField label="Collection link (demo)" value={shareUrl} />
        <div className="k-row">
          <ShareButton
            title="Nafiu's Wedding"
            text="Join Nafiu's Wedding on Keo."
            url={shareUrl}
            label="Share (device share sheet or copy)"
          />
        </div>
      </div>
      <div className="k-stack">
        <LoadingCard />
        <div className="k-card">
          <StatePanel kind="empty" title="No collections yet">
            Create one for a wedding, birthday or family need, or open a link someone sent you.
          </StatePanel>
        </div>
        <div className="k-card">
          <StatePanel
            kind="error"
            title="We could not load this collection"
            action={<Button variant="outline">Try again</Button>}
          >
            Check your connection. Your money is not affected.
          </StatePanel>
        </div>
        <div className="k-card">
          <StatePanel kind="success" title="Payment confirmed">
            Your contribution is recorded. Your receipt is below.
          </StatePanel>
        </div>
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Leave without saving?"
        description="Your draft collection will be lost."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Keep editing
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setOpen(false);
                toast('Draft discarded (demo)', 'info');
              }}
            >
              Discard draft
            </Button>
          </>
        }
      >
        <p className="k-small k-muted">
          On phones this opens from the bottom; on larger screens it is a centred dialog. Escape or
          the backdrop closes it, and focus returns to the button that opened it.
        </p>
      </Sheet>
    </div>
  );
}

export function NavigationPreviews() {
  const [path, setPath] = useState('/home');
  return (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-8)' }}>
      <div className="k-stack">
        <h3>Public navigation</h3>
        <div className="k-frames">
          <figure className="k-frame k-frame--phone">
            <div className="k-frame__screen k-frame__screen--phone k-frame__screen--header">
              <PublicHeader pathname="/faq" framed />
            </div>
            <figcaption className="k-frame__caption">
              Mobile, 390 px. Open the menu: Escape closes it.
            </figcaption>
          </figure>
          <figure className="k-frame k-frame--desktop">
            <div className="k-frame__screen k-frame__screen--desktop k-frame__screen--header">
              <PublicHeader pathname="/how-it-works" framed />
            </div>
            <figcaption className="k-frame__caption">
              Desktop. Active page: How it works.
            </figcaption>
          </figure>
        </div>
      </div>
      <div className="k-stack">
        <h3>App navigation</h3>
        <div className="k-design__controls">
          <Segmented
            legend="Active destination"
            hideLegend={false}
            size="sm"
            value={path}
            onChange={setPath}
            options={[
              { value: '/home', label: 'Home' },
              { value: '/collections', label: 'Collections' },
              { value: '/create', label: 'Create' },
              { value: '/activity', label: 'Activity' },
              { value: '/profile', label: 'Profile' },
            ]}
          />
          <p className="k-small k-muted">
            Links inside the frames open the real routes. Long names truncate safely.
          </p>
        </div>
        <div className="k-frames">
          <ShellFrame kind="phone" path={path} caption="Mobile: bottom navigation" />
          <ShellFrame kind="tablet" path={path} caption="Tablet: compact rail" />
          <ShellFrame kind="desktop" path={path} caption="Desktop: sidebar" />
        </div>
      </div>
    </div>
  );
}

function ShellFrame({
  kind,
  path,
  caption,
}: {
  kind: 'phone' | 'tablet' | 'desktop';
  path: string;
  caption: string;
}) {
  const title =
    {
      '/home': 'Home',
      '/collections': 'Collections',
      '/create': 'Create a collection',
      '/activity': 'Activity',
      '/profile': 'Profile',
    }[path] ?? 'Home';
  return (
    <figure className={`k-frame k-frame--${kind}`}>
      <div
        className={`k-frame__screen k-frame__screen--${kind}`}
        style={
          kind === 'desktop' ? { height: 520 } : kind === 'phone' ? { height: 620 } : undefined
        }
      >
        <AppShell pathname={path} framed banner={<TestnetBanner />}>
          <PageHeader title={title} description="Preview destination." />
          <PlaceholderBlock title="Screen content">
            Full screens arrive in later prompts.
          </PlaceholderBlock>
        </AppShell>
      </div>
      <figcaption className="k-frame__caption">{caption}</figcaption>
    </figure>
  );
}

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'organizer', label: 'Organizer' },
  { value: 'contributor', label: 'Contributor' },
  { value: 'recipient', label: 'Recipient' },
  { value: 'public', label: 'Visitor' },
];

export function CompositionPreview({ data, linkCode }: { data: DemoCollection; linkCode: string }) {
  const [role, setRole] = useState<Role>('organizer');
  return (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-6)' }}>
      <div className="k-design__controls">
        <Segmented
          legend="View as"
          hideLegend={false}
          value={role}
          onChange={setRole}
          options={ROLE_OPTIONS}
        />
        <p className="k-small k-muted" style={{ maxWidth: '30rem' }}>
          Each role gets exactly its shared projection: only the organizer sees individual amounts;
          a contributor sees their own; a visitor sees totals only.
        </p>
      </div>
      <div className="k-frames">
        <figure className="k-frame k-frame--phone">
          <div className="k-frame__screen k-frame__screen--phone">
            <AppShell
              pathname="/collections/demo"
              framed
              banner={<TestnetBanner />}
              viewer={ROLE_VIEWER[role]}
            >
              <CollectionOverview data={data} role={role} linkCode={linkCode} />
            </AppShell>
          </div>
          <figcaption className="k-frame__caption">Mobile, 390 px (scroll inside)</figcaption>
        </figure>
        <figure className="k-frame k-frame--desktop">
          <div className="k-frame__screen k-frame__screen--desktop">
            <AppShell
              pathname="/collections/demo"
              framed
              banner={<TestnetBanner />}
              viewer={ROLE_VIEWER[role]}
            >
              <CollectionOverview data={data} role={role} linkCode={linkCode} />
            </AppShell>
          </div>
          <figcaption className="k-frame__caption">Desktop equivalent (scroll inside)</figcaption>
        </figure>
      </div>
    </div>
  );
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Search } from 'lucide-react';
import { KeoAppIcon, KeoLogo, KeoSymbol, SYMBOL, WORDMARK } from '../src/components/brand/Logo';
import { Button, IconButton } from '../src/components/ui/Button';
import { Notice, ProgressBar, StatusBadge } from '../src/components/ui/Display';
import { TextField } from '../src/components/ui/Field';
import { TxStatusRow } from '../src/components/ui/Keo';
import { visibleAttempts } from '../src/components/contribute/LivePayments';
import { ContributionLink } from '../src/components/contribute/ContributionLink';
import { canShowContributionLink } from '../src/lib/share';

test('logo is named for assistive technology, or hidden when a label already names it', () => {
  assert.match(html(<KeoLogo />), /role="img" aria-label="Keo"/);
  const hidden = html(<KeoSymbol title={null} />);
  assert.match(hidden, /aria-hidden="true"/);
  assert.doesNotMatch(hidden, /role="img"/);
});

test('source SVG files use the same geometry as the component', () => {
  const read = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
  for (const f of [
    'keo-logo.svg',
    'keo-logo-on-dark.svg',
    'keo-logo-mono.svg',
    'keo-symbol.svg',
    'keo-symbol-on-dark.svg',
    'keo-symbol-mono.svg',
    'keo-symbol-mono-white.svg',
    'keo-app-icon.svg',
    'icon.svg',
  ]) {
    const svg = read(f === 'icon.svg' ? 'src/app/icon.svg' : 'public/brand/' + f);
    assert.ok(svg.includes(SYMBOL), f);
    assert.equal(svg.includes(WORDMARK.letters), f.startsWith('keo-logo'), f);
    assert.equal(svg.match(/<circle /g)?.length, 1, f);
    assert.match(svg, /<title[^>]*>Keo<\/title>/, f);
    if (!f.includes('mono')) assert.match(svg, /#E3A53B/, f);
  }
});
test('the favicon enlarges the original open circle on its tile', () => {
  assert.match(html(<KeoAppIcon height={16} />), /translate\(3 3\)/);
  assert.match(html(<KeoAppIcon height={64} />), /translate\(5 5\)/);
});

test('status badges carry words, not colour alone', () => {
  const out = html(<StatusBadge tone="warning">Below minimum</StatusBadge>);
  assert.match(out, /Below minimum/);
  assert.match(out, /<svg[^>]*aria-hidden="true"/);
});

test('icon buttons always have an accessible name', () => {
  assert.match(html(<IconButton icon={Search} label="Search" />), /aria-label="Search"/);
});

test('a loading button stays focusable and announces busy', () => {
  const out = html(
    <Button loading loadingLabel="Saving">
      Save
    </Button>,
  );
  assert.match(out, /aria-busy="true"/);
  assert.match(out, /aria-disabled="true"/);
  assert.doesNotMatch(out, / disabled=""/);
  assert.match(out, /Saving/);
});

test('field errors are linked to the input and mark it invalid', () => {
  const out = html(<TextField label="Name" error="Enter a name." />);
  const describedBy = /aria-describedby="([^"]+)"/.exec(out)![1]!;
  assert.match(out, /aria-invalid="true"/);
  assert.ok(out.includes(`id="${describedBy.split(' ')[0]}"`));
  assert.match(out, /Enter a name\./);
});

test('progress bars expose a readable value', () => {
  const out = html(<ProgressBar bps={9000} label="Met the minimum" valueText="18 of 20, 90%" />);
  assert.match(out, /role="progressbar"/);
  assert.match(out, /aria-valuenow="90"/);
  assert.match(out, /aria-valuetext="18 of 20, 90%"/);
  assert.match(
    html(<ProgressBar bps={12800} label="Goal" valueText="128%" />),
    /aria-valuenow="100"/,
  );
});

test('live notices use alert for danger and status otherwise; static ones are silent', () => {
  assert.match(
    html(
      <Notice tone="danger" live>
        x
      </Notice>,
    ),
    /role="alert"/,
  );
  assert.match(
    html(
      <Notice tone="success" live>
        x
      </Notice>,
    ),
    /role="status"/,
  );
  assert.doesNotMatch(html(<Notice tone="info">x</Notice>), /role=/);
});

test('an uncertain transaction never renders as confirmed', () => {
  const out = html(<TxStatusRow status="uncertain" what="Contribution" />);
  assert.match(out, /Taking longer than usual/);
  assert.doesNotMatch(out, /Confirmed/);
  assert.match(out, /k-badge--warning/);
});

test('the contribution link is for the organizer of an open collection, and shows the share path', () => {
  const can = (state: string, organizer: boolean, publicCode: string | null) =>
    canShowContributionLink({ state, organizer, publicCode });
  assert.equal(can('active', true, 'c51ywanh6egev0z2'), true);
  assert.equal(can('active', false, 'c51ywanh6egev0z2'), false);
  assert.equal(can('invitation_pending', true, 'c51ywanh6egev0z2'), false);
  assert.equal(can('active', true, null), false);
  const markup = html(<ContributionLink code="c51ywanh6egev0z2" />);
  assert.match(markup, /Contribution link/);
  assert.match(markup, /\/c\/c51ywanh6egev0z2/);
  assert.match(markup, /Copy link/);
});

test('cancelled payment attempts are shown only while they are the latest', () => {
  const a = (state: 'credited' | 'not_sent', id: number) => ({ state, id });
  const ids = (l: { id: number }[]) => l.map((x) => x.id);
  // newest first: a success after four refusals hides the refusals
  assert.deepEqual(
    ids(visibleAttempts([a('credited', 5), a('not_sent', 4), a('not_sent', 3), a('not_sent', 2)])),
    [5],
  );
  // the latest refusal stays visible, older ones do not
  assert.deepEqual(
    ids(visibleAttempts([a('not_sent', 3), a('not_sent', 2), a('credited', 1)])),
    [3, 1],
  );
  // other states are never hidden, and at most five are listed
  assert.equal(visibleAttempts(Array.from({ length: 8 }, (_, i) => a('credited', i))).length, 5);
});

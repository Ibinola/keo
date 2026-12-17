import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Search } from 'lucide-react';
import {
  FAVICON,
  KeoAppIcon,
  KeoLogo,
  KeoSymbol,
  SYMBOL,
  WORDMARK,
} from '../src/components/brand/Logo';
import { Button, IconButton } from '../src/components/ui/Button';
import { Notice, ProgressBar, StatusBadge } from '../src/components/ui/Display';
import { TextField } from '../src/components/ui/Field';
import { TxStatusRow } from '../src/components/ui/Keo';

test('logo is named for assistive technology, or hidden when a label already names it', () => {
  assert.match(html(<KeoLogo />), /role="img" aria-label="Keo"/);
  const hidden = html(<KeoSymbol title={null} />);
  assert.match(hidden, /aria-hidden="true"/);
  assert.doesNotMatch(hidden, /role="img"/);
});

test('source SVG files use the same geometry as the component', () => {
  const read = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
  const has = (svg: string, parts: { d: string }[]) => parts.every((p) => svg.includes(p.d));
  for (const f of ['keo-logo.svg', 'keo-logo-on-dark.svg', 'keo-logo-mono.svg']) {
    const svg = read(`public/brand/${f}`);
    assert.ok(svg.includes(WORDMARK.letters) && has(svg, WORDMARK.ring), `${f} geometry`);
    assert.match(svg, /<title[^>]*>Keo<\/title>/, `${f} accessible name`);
  }
  for (const f of ['keo-symbol.svg', 'keo-symbol-on-dark.svg', 'keo-symbol-mono.svg']) {
    const svg = read(`public/brand/${f}`);
    assert.ok(has(svg, SYMBOL.ring), `${f} geometry`);
    assert.match(svg, /<title[^>]*>Keo<\/title>/, `${f} accessible name`);
  }
  // The favicon uses the small-size cut with wider gaps.
  assert.ok(has(read('src/app/icon.svg'), FAVICON.ring));
});

test('app icon switches to the favicon cut at small sizes', () => {
  assert.ok(FAVICON.ring.every((p) => html(<KeoAppIcon height={16} />).includes(p.d)));
  assert.ok(SYMBOL.ring.length === 3 && WORDMARK.ring.length === 3);
  assert.ok(!html(<KeoAppIcon height={64} />).includes(FAVICON.ring[0]!.d));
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

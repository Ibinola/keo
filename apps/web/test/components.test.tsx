import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Search } from 'lucide-react';
import { KeoLogo, KeoSymbol, SYMBOL_PATHS, WORDMARK_PATHS } from '../src/components/brand/Logo';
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
  const brand = join(import.meta.dirname, '../public/brand');
  for (const f of [
    'keo-symbol.svg',
    'keo-logo.svg',
    'keo-logo-on-dark.svg',
    'keo-symbol-mono.svg',
  ]) {
    const svg = readFileSync(join(brand, f), 'utf8');
    assert.ok(svg.includes(SYMBOL_PATHS.arms), `${f} arms`);
    assert.ok(svg.includes(`r="${SYMBOL_PATHS.dot.r}"`), `${f} dot`);
    assert.match(svg, /<title[^>]*>Keo<\/title>/, `${f} accessible name`);
  }
  const logo = readFileSync(join(brand, 'keo-logo.svg'), 'utf8');
  assert.ok(logo.includes(WORDMARK_PATHS.e) && logo.includes(WORDMARK_PATHS.k));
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

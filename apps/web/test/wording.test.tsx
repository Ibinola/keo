// One word for each step, everywhere (D82): the recipient accepts, the organizer opens, a passkey
// approves, and "paused" is only ever the organizer's choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { ERROR_CODES, type CollectionState } from '@keo/shared';
import { EstimatedAmount } from '../src/components/ui/Money';
import { accountStatus, statusView, type AccountCollectionFacts } from '../src/lib/collections';
import { formatDeadline } from '../src/lib/draft';

const text = (h: string) =>
  h
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** State: [with a separate recipient, when the organizer is the recipient]. */
const LABELS: Record<CollectionState, [string, string]> = {
  draft: ['Draft', 'Draft'],
  invitation_pending: ['Awaiting recipient', 'Not open yet'],
  acceptance_pending: ['Awaiting recipient', 'Not open yet'],
  accepted: ['Accepted', 'Ready to open'],
  activation_pending: ['Opening', 'Opening'],
  active: ['Open', 'Open'],
  approval_expired: ['Awaiting recipient', 'Not open yet'],
  revocation_pending: ['Awaiting recipient', 'Awaiting recipient'],
  revoked: ['Awaiting recipient', 'Not open yet'],
  abandoned: ['Cancelled', 'Cancelled'],
};

test('every state has one plain label, and none speaks of approving or activating', () => {
  for (const [state, [other, own]] of Object.entries(LABELS) as [
    CollectionState,
    [string, string],
  ][])
    for (const [self, label] of [
      [false, other],
      [true, own],
    ] as const) {
      const v = statusView(state, { self, recipient: 'Ada' });
      assert.equal(v.label, label, `${state}, self ${self}`);
      assert.doesNotMatch(`${v.label} ${v.detail}`, /approv|activ|withdr/i, state);
    }
});

test('waiting for the network, open, paused and closed stay different things', () => {
  const say = (state: CollectionState, more: { paused?: boolean; closed?: boolean } = {}) => {
    const v = statusView(state, { self: false, recipient: 'Ada', ...more });
    return `${v.label}: ${v.detail}`;
  };
  assert.equal(say('activation_pending'), 'Opening: Waiting for confirmation that it is open.');
  assert.equal(say('active'), 'Open: People can contribute until the closing date.');
  assert.equal(say('active', { paused: true }), 'Open: Contributions are paused for now.');
  assert.equal(say('active', { closed: true }), 'Closed: The closing date has passed.');
});

test('a real collection reads the same to its organizer and its recipient', () => {
  const facts = (roles: Partial<AccountCollectionFacts['roles']>): AccountCollectionFacts => ({
    id: 'c1',
    title: 'Roof',
    state: 'accepted',
    type: 'fixed',
    deadlineUnix: 4_000_000_000,
    roles: { organizer: false, recipient: false, memberNumber: null, ...roles },
    organizerName: 'Dorcas',
    recipientName: 'Ada',
    heldBase: 0n,
    payouts: 0,
    pending: false,
    unmatched: false,
    archived: false,
    invitation: 'used',
  });
  assert.equal(accountStatus(facts({ organizer: true }), false).label, 'Accepted');
  assert.equal(accountStatus(facts({ recipient: true }), false).label, 'Accepted');
  const self = facts({ organizer: true, recipient: true });
  assert.equal(accountStatus(self, false).label, 'Ready to open');
  assert.match(
    accountStatus({ ...self, state: 'draft' }, false).detail,
    /Accept as the recipient, then open it as the organizer\./,
  );
});

test('what Keo stops by itself is on hold; only an organizer pauses contributions', () => {
  for (const code of ['POT_UNVERIFIED', 'NOT_RECONCILED'] as const) {
    assert.match(ERROR_CODES[code], /payments are on hold/i);
    assert.doesNotMatch(ERROR_CODES[code], /paused/);
  }
  assert.match(ERROR_CODES.CONTRIBUTIONS_PAUSED, /organizer has paused contributions/);
  assert.match(ERROR_CODES.CANCEL_ACCEPTED, /acceptance still counts.*taken back first/);
});

test('an amount shows its estimate and the exact test USDC once', () => {
  const show = (props: Partial<Parameters<typeof EstimatedAmount>[0]> = {}) =>
    text(
      renderToStaticMarkup(
        <EstimatedAmount
          estimate="₦2,500"
          settlement="1.5625 test USDC"
          currency="NGN"
          {...props}
        />,
      ),
    );
  assert.equal(show({ explain: false }), 'About ₦2,500 Estimated value of 1.5625 test USDC');
  // Where someone is about to confirm, the words say what is paid.
  assert.match(
    show({ caption: 'You are contributing about', exactLabel: 'You pay exactly' }),
    /^You are contributing about About ₦2,500 You pay exactly 1\.5625 test USDC What does this/,
  );
});

test('closing times in Lagos say WAT, like every other time Keo shows', () => {
  const at = Date.parse('2027-01-15T17:00:00Z');
  assert.match(formatDeadline(at, 'Africa/Lagos'), /15 Jan 2027.*18:00 WAT$/);
  assert.match(formatDeadline(at, 'Europe/London'), /17:00 GMT$/);
});

test('no page tells a visitor to run a command', () => {
  const src = resolve(import.meta.dirname, '../src');
  const files = (dir: string): string[] =>
    readdirSync(join(src, dir), { withFileTypes: true, recursive: true })
      .filter((f) => f.isFile() && /\.tsx?$/.test(f.name))
      .map((f) => join(f.parentPath, f.name));
  // The design pages are a tool for whoever works on Keo and are not served to the public.
  const seen = ['app', 'components', 'lib'].flatMap(files).filter((f) => !/\/design\//.test(f));
  assert.ok(seen.length > 60, `${seen.length} files`);
  for (const f of seen) {
    const code = readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /npm (run|ci)\b/, f);
  }
});

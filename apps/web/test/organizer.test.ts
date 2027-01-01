// Prompt 13C: organizer creation rules, draft persistence, lifecycle journey and summaries.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KeoError } from '@keo/shared';
import {
  apply,
  computeEconomics,
  closingShortcut,
  convertEntry,
  demoCheckCode,
  emptyInput,
  estimateIn,
  parseLocalDeadline,
  publicCode,
  reconcile,
  settle,
  validateAll,
  validateStep,
  type Draft,
  type DraftInput,
} from '../src/lib/draft';
import * as store from '../src/lib/draft-store';
import { freezeTerms } from '../src/app/(app)/create/actions';
import { statusView, seedSummaries, summaryFromDraft, inTab } from '../src/lib/collections';

const NOW = Date.parse('2026-12-17T10:00:00Z');
const lagos = (days: number) =>
  new Date(Date.now() + days * 86_400_000 + 3_600_000).toISOString().slice(0, 16);
const base = (over: Partial<DraftInput> = {}): DraftInput => ({
  ...emptyInput('Africa/Lagos'),
  title: "Nafiu's wedding",
  expectedMembers: '20',
  deadlineLocal: '2027-01-15T18:00',
  type: 'minimum',
  currency: 'NGN',
  amount: '2000',
  recipientKind: 'other',
  recipientName: 'Nafiu',
  acknowledged: true,
  ...over,
});

test('A: minimum wedding is 1.25 test USDC each and a baseline of 40,000 naira', () => {
  const e = computeEconomics(base());
  assert.equal(e.enteredMinor, 200_000n);
  assert.equal(settle(e.amountBase as bigint), '1.25 test USDC');
  assert.equal(settle(e.baselineBase as bigint), '25.00 test USDC');
  assert.equal(estimateIn(e.baselineBase as bigint, 'NGN'), '₦40,000');
  assert.equal(validateAll(base(), NOW), null);
});

test('B: fixed 20 × ₦5,000 expects ₦100,000', () => {
  const e = computeEconomics(base({ type: 'fixed', amount: '5000' }));
  assert.equal(e.expectedTotalMinor, 10_000_000n);
  assert.equal(estimateIn(e.baselineBase as bigint, 'NGN'), '₦100,000');
});

test('C: flexible has no required amount, with or without a goal; fixed never takes a goal', () => {
  const f = base({ type: 'flexible', amount: '', goal: '' });
  assert.equal(validateAll(f, NOW), null);
  assert.equal(computeEconomics(f).amountBase, null);
  const g = base({ type: 'flexible', amount: '', goal: '1,000,000' });
  assert.equal(validateAll(g, NOW), null);
  assert.equal(estimateIn(computeEconomics(g).goalBase as bigint, 'NGN'), '₦1,000,000');
  assert.equal(
    computeEconomics(base({ type: 'fixed', amount: '1000', goal: '999999' })).goalBase,
    null,
  );
});

test('D: GBP, USD and EUR keep the original entry and convert at the demo rate', () => {
  const gbp = computeEconomics(base({ currency: 'GBP', amount: '12.50' }));
  assert.equal(gbp.enteredMinor, 1250n);
  assert.equal(settle(gbp.amountBase as bigint), '15.625 test USDC');
  const usd = computeEconomics(base({ currency: 'USD', amount: '10' }));
  assert.equal(settle(usd.amountBase as bigint), '10.00 test USDC');
  const eur = computeEconomics(base({ currency: 'EUR', amount: '9.20' }));
  assert.equal(settle(eur.amountBase as bigint), '10.00 test USDC');
  // Required amounts round up (D08): never below what was asked.
  assert.ok((gbp.amountBase as bigint) * 80n >= 1250n * 10n ** 7n);
});

test('changing entry currency converts the value, never the symbol', () => {
  const c = convertEntry(base({ goal: '1,000,000' }), 'GBP');
  assert.equal(c.amount, '1');
  assert.equal(c.goal, '500');
  assert.equal(convertEntry(base({ amount: '' }), 'USD').amount, '');
  // Held to the same maximum as an account draft: $1,000,000 is above it in naira.
  const over = convertEntry(base({ currency: 'USD', amount: '5', goal: '1000000' }), 'NGN');
  assert.deepEqual([over.amount, over.goal, over.problems], ['8000', null, { goal: 'large' }]);
});

test('G: validation covers malformed money, dates, counts and recipients', () => {
  for (const amount of ['', '1,50', '2,,000', '1e3', '-5', '0', '1.234', 'abc', '2 000'])
    assert.ok(validateStep(2, base({ amount }), NOW).amount, `amount ${amount}`);
  assert.ok(validateStep(2, base({ amount: '5' }), NOW).amount, 'below 0.01 USDC');
  assert.ok(validateStep(2, base({ amount: '99999999999999' }), NOW).amount, 'too large');
  assert.ok(validateStep(2, base({ goal: '10000' }), NOW).goal, 'goal below baseline');
  assert.equal(validateStep(2, base({ goal: '40000' }), NOW).goal, undefined);
  for (const expectedMembers of ['', '0', '1.5', '100001', '-3', 'ten'])
    assert.ok(validateStep(1, base({ expectedMembers }), NOW).expectedMembers, expectedMembers);
  assert.equal(
    validateStep(1, base({ expectedMembers: '100000' }), NOW).expectedMembers,
    undefined,
  );
  assert.ok(validateStep(1, base({ title: '   ' }), NOW).title);
  assert.ok(validateStep(1, base({ title: 'x'.repeat(121) }), NOW).title);
  assert.ok(validateStep(1, base({ title: 'bad\u0007title' }), NOW).title);
  assert.equal(validateStep(1, base({ title: 'Ọmọ Ayọ̀ ✨' }), NOW).title, undefined);
  assert.ok(
    validateStep(1, base({ deadlineLocal: '2026-12-17T10:30' }), NOW).deadlineLocal,
    'past or too soon',
  );
  assert.ok(validateStep(1, base({ deadlineLocal: '2027-02-30T10:00' }), NOW).deadlineLocal);
  assert.ok(
    validateStep(1, base({ deadlineLocal: '2040-01-01T10:00' }), NOW).deadlineLocal,
    'over 5 years',
  );
  assert.ok(validateStep(1, base({ deadlineLocal: '' }), NOW).deadlineLocal);
  assert.ok(validateStep(3, base({ recipientName: '' }), NOW).recipientName);
  assert.ok(validateStep(3, base({ recipientName: 'dorcas' }), NOW).recipientName, 'self name');
  assert.equal(
    validateStep(3, base({ recipientKind: 'self', recipientName: '' }), NOW).recipientName,
    undefined,
  );
  assert.ok(validateStep(4, base({ acknowledged: false }), NOW).acknowledged);
});

test('deadline is stored as one instant and shown in the chosen time zone', () => {
  assert.equal(
    parseLocalDeadline('2027-01-15T18:00', 'Africa/Lagos'),
    Date.UTC(2027, 0, 15, 17, 0),
  );
  assert.equal(
    parseLocalDeadline('2027-01-15T18:00', 'Europe/London'),
    Date.UTC(2027, 0, 15, 18, 0),
  );
  assert.equal(
    parseLocalDeadline('2027-07-01T12:00', 'Europe/London'),
    Date.UTC(2027, 6, 1, 11, 0),
  );
  assert.equal(parseLocalDeadline('2027-01-15T18:00', 'Not/AZone'), null);
  assert.equal(parseLocalDeadline('15/01/2027', 'Africa/Lagos'), null);
});

// ------------------------------------------------------------------------------ lifecycle
function draftOf(input: DraftInput, state: Draft['state'] = 'draft'): Draft {
  return {
    v: 1,
    id: 'abc123xyz',
    createdAt: '2026-12-17T10:00:00.000Z',
    updatedAt: '2026-12-17T10:00:00.000Z',
    revision: 1,
    state,
    step: 4,
    input,
  };
}

test('someone else: invitation, acceptance, check code, activation; no shortcut from draft', () => {
  const d = draftOf(base());
  assert.throws(() => apply(d, 'submit_acceptance'), KeoError);
  assert.throws(() => apply(d, 'submit_activation'), KeoError);
  const inv = { ...d, state: apply(d, 'send_invitation') };
  assert.equal(inv.state, 'invitation_pending');
  assert.throws(() => apply(inv, 'submit_activation'), KeoError);
  const pending = { ...inv, state: apply(inv, 'submit_acceptance') };
  assert.equal(apply(pending, 'acceptance_confirmed'), 'accepted');
  // Not "ready" until the check code is confirmed (D82).
  assert.equal(statusView('accepted', { self: false, recipient: 'Nafiu' }).label, 'Accepted');
  assert.match(
    statusView('accepted', { self: false, recipient: 'Nafiu' }).detail,
    /Confirm the check code/,
  );
  const agreed = statusView('accepted', { self: false, recipient: 'Nafiu', codeConfirmed: true });
  assert.deepEqual(
    [agreed.label, agreed.detail],
    ['Ready to open', 'Everything is agreed. You can open it now.'],
  );
  assert.match(demoCheckCode(inv), /^\d{6}$/);
  assert.notEqual(
    demoCheckCode(inv),
    demoCheckCode({ ...inv, invitation: { sentAt: '', expiresAt: '', round: 2 } }),
  );
});

test('E: self-collection has no invitation or check code but still needs acceptance, then activation', () => {
  const d = draftOf(base({ recipientKind: 'self', recipientName: '' }));
  assert.throws(() => apply(d, 'send_invitation'), KeoError);
  const accepting = { ...d, state: apply(d, 'submit_acceptance') };
  assert.equal(accepting.state, 'acceptance_pending');
  assert.throws(() => apply(accepting, 'submit_activation'), KeoError);
  const accepted = { ...accepting, state: apply(accepting, 'acceptance_confirmed') };
  const me = { self: true, recipient: 'Dorcas (you)' };
  assert.equal(statusView('acceptance_pending', me).label, 'Not open yet');
  assert.equal(statusView('accepted', me).label, 'Ready to open');
  assert.equal(statusView('activation_pending', me).label, 'Opening');
  assert.equal(apply(accepted, 'submit_activation'), 'activation_pending');
});

test('G: an expired invitation becomes "approval expired" and can be replaced', () => {
  const inv = {
    ...draftOf(base(), 'invitation_pending'),
    invitation: {
      sentAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2026-12-08T00:00:00.000Z',
      round: 1,
    },
  };
  const r = reconcile(inv, NOW);
  assert.equal(r.state, 'approval_expired');
  assert.equal(apply(r, 'send_invitation'), 'invitation_pending');
  assert.equal(reconcile(inv, Date.parse('2026-12-02T00:00:00Z')).state, 'invitation_pending');
});

test('I: a fresh active collection has its own link and zero progress', () => {
  const d = {
    ...draftOf(base(), 'active'),
    frozen: {
      termsHash: 'a'.repeat(64),
      salt: 'b'.repeat(64),
      amountBase: '12500000',
      goalBase: '0',
      deadlineUnix: 1_800_000_000,
      frozenAt: '',
    },
  };
  assert.equal(publicCode(d), 'new-abc123xyz');
  const s = summaryFromDraft(d);
  assert.equal(s.progress?.people, '0 people contributed');
  assert.equal(s.progress?.expected, '20 contributors expected');
  assert.match(s.progress?.collected ?? '', /^₦0/);
  assert.equal(s.status.label, 'Open');
});

test('seed collections are labelled examples in Active and History; drafts only come from local work', () => {
  const seeds = seedSummaries();
  assert.ok(seeds.every((s) => !s.local));
  for (const role of ['organizing', 'contributing', 'receiving'] as const)
    assert.ok(
      seeds.some((s) => s.roles.includes(role)),
      role,
    );
  assert.equal(inTab(seeds, 'drafts').length, 0);
  assert.ok(inTab(seeds, 'active').length >= 4);
  assert.deepEqual(
    inTab(seeds, 'history').map((s) => [s.status.label, s.tags[0]?.label]),
    [['Closed', 'Paid out']],
  );
  assert.ok(seeds.every((s) => !s.mayArchive));
  assert.ok(seeds.some((s) => s.tags.some((t) => t.label === 'Invitation expired')));
  assert.ok(seeds.some((s) => s.status.label === 'Awaiting recipient'));
  const draftSummary = summaryFromDraft(draftOf(base()));
  assert.match(draftSummary.next.href, /^\/create\?draft=abc123xyz&step=4$/);
  assert.equal(draftSummary.tab, 'drafts');
});

// ----------------------------------------------------------------------- local draft store
class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}
const storage = new MemoryStorage();
Object.assign(globalThis, {
  window: { localStorage: storage, addEventListener() {}, removeEventListener() {} },
});

beforeEach(() => storage.data.clear());

test('F: drafts survive reload, update with a revision check, and discard only while editable', () => {
  const d = store.createDraft(base(), 2);
  assert.equal(store.listDrafts().length, 1);
  const saved = store.saveDraft({ ...d, input: { ...d.input, title: 'Edited' } }, d.revision);
  assert.equal(store.getDraft(d.id)?.input.title, 'Edited');
  assert.throws(
    () => store.saveDraft({ ...saved, step: 3 }, d.revision),
    /another tab/,
    'stale write refused',
  );
  assert.throws(() => store.saveDraft({ ...saved, id: 'missing12' }, 1), KeoError);
  store.discardDraft(d.id);
  assert.equal(store.getDraft(d.id), null);
  store.discardDraft(d.id); // already gone: harmless
});

test('H: once locked, terms cannot be edited, replaced or discarded', () => {
  const d = store.createDraft(base(), 4);
  const frozen = {
    termsHash: 'a'.repeat(64),
    salt: 'b'.repeat(64),
    amountBase: '1',
    goalBase: '0',
    deadlineUnix: 1_800_000_000,
    frozenAt: '',
  };
  const sent = store.saveDraft({ ...d, state: apply(d, 'send_invitation'), frozen }, d.revision);
  assert.throws(
    () =>
      store.saveDraft(
        { ...sent, input: { ...sent.input, recipientName: 'Someone else' } },
        sent.revision,
      ),
    (e: unknown) => e instanceof KeoError && e.code === 'TERMS_LOCKED',
  );
  assert.throws(
    () => store.saveDraft({ ...sent, input: { ...sent.input, amount: '1' } }, sent.revision),
    KeoError,
  );
  assert.throws(
    () => store.saveDraft({ ...sent, frozen: { ...frozen, amountBase: '2' } }, sent.revision),
    KeoError,
  );
  assert.throws(() => store.discardDraft(d.id), KeoError);
  // Lifecycle state may still move (acceptance) without touching the terms.
  const next = store.saveDraft({ ...sent, state: apply(sent, 'submit_acceptance') }, sent.revision);
  assert.equal(next.state, 'acceptance_pending');
});

test('corrupt or foreign storage is ignored, never trusted', () => {
  storage.setItem(store.STORAGE_KEY, '{not json');
  assert.deepEqual(store.listDrafts(), []);
  storage.setItem(
    store.STORAGE_KEY,
    JSON.stringify({ version: 1, drafts: [{ id: '../x', v: 1 }, 7, null] }),
  );
  assert.deepEqual(store.listDrafts(), []);
  const good = store.createDraft(base());
  const env = JSON.parse(storage.getItem(store.STORAGE_KEY) as string);
  env.drafts.push({ ...good, id: 'zzzzzz1', input: { ...good.input, currency: 'JPY' } });
  storage.setItem(store.STORAGE_KEY, JSON.stringify(env));
  assert.equal(store.listDrafts().length, 1);
});

test('the store holds no secrets: only draft facts and a public fingerprint', () => {
  const d = store.createDraft(base(), 4);
  const text = storage.getItem(store.STORAGE_KEY) as string;
  assert.ok(!/blinding|privateKey|secret|seed|token/i.test(text));
  assert.ok(d.id.length >= 6);
});

// ------------------------------------------------------------------------------ server action
test('freezing re-derives the amounts on the server and never returns private values', async () => {
  const ok = await freezeTerms(base({ deadlineLocal: lagos(30) }));
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.frozen.amountBase, '12500000');
  assert.match(ok.frozen.termsHash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(ok).includes('blinding'));
  const again = await freezeTerms(base({ deadlineLocal: lagos(30) }));
  assert.ok(again.ok && again.frozen.salt !== ok.frozen.salt, 'fresh salt each time');
});

test('freezing refuses invalid, tampered or unacknowledged input', async () => {
  const bad = await freezeTerms(base({ deadlineLocal: lagos(-1) }));
  assert.equal(bad.ok, false);
  assert.equal(!bad.ok && bad.step, 3);
  const noAck = await freezeTerms(base({ deadlineLocal: lagos(30), acknowledged: false }));
  assert.equal(!noAck.ok && noAck.step, 4);
  const evil = await freezeTerms({
    ...base({ deadlineLocal: lagos(30) }),
    amount: { x: 1 } as unknown as string,
  });
  assert.equal(evil.ok, false);
  const gbp = await freezeTerms(
    base({ deadlineLocal: lagos(30), currency: 'GBP', amount: '12.50' }),
  );
  assert.ok(gbp.ok && gbp.frozen.amountBase === '156250000');
});

test('practice setup validates the schedule on the recipient screen and checks the final headcount against goals', () => {
  const start = base({ expectedMembers: '', deadlineLocal: '' });
  assert.deepEqual(validateStep(1, start, NOW, undefined, 'practice'), {});
  assert.equal(validateAll(start, NOW)?.step, 1);
  const error = validateAll(start, NOW, undefined, 'practice');
  assert.equal(error?.step, 3);
  assert.ok(error?.errors.expectedMembers && error.errors.deadlineLocal);
  assert.equal(validateAll(base({ goal: '2000' }), NOW, undefined, 'practice')?.step, 2);
  assert.equal(validateAll(base({ acknowledged: false }), NOW, undefined, 'practice')?.step, 4);
});
test('date shortcuts use the date in the draft zone, including across midnight and DST', () => {
  const now = Date.parse('2027-03-08T23:30:00Z');
  assert.equal(closingShortcut(7, 'Africa/Lagos', now), '2027-03-16T18:00');
  assert.equal(closingShortcut(7, 'America/New_York', now), '2027-03-15T18:00');
});

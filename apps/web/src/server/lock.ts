// Locks an account draft into a real, account-owned collection RECORD (Prompt 14). The economics are
// re-derived on the server from the stored draft (never from the browser), exactly as the 13C
// action does, and Terms V2 is derived from database rows by @keo/db freezeTerms. The private
// blinding value stays in the database. Off-chain only: nothing is sent, signed or deployed, the
// recipient is not bound (a self-collection binds the organizer), and the collection is NOT active.
import { chosenCover } from '../lib/covers';
import { randomBytes } from 'node:crypto';
import { demoRate, KeoError, randomHex32, WEDDING_CAPTURED_AT } from '@keo/shared/server';
import {
  FACTORY_CONTRACT,
  getAccountDraft,
  lockAccountDraft,
  POT_WASM_HASH,
  type Db,
} from '@keo/db';
import {
  ASSET,
  computeEconomics,
  expectedMembersOf,
  parseDraft,
  parseLocalDeadline,
  validateAll,
  type Draft,
} from '../lib/draft';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function newPublicCode(): string {
  // 16 characters from 36 (about 82 bits); rejection sampling keeps it unbiased.
  let out = '';
  while (out.length < 16) {
    for (const b of randomBytes(32)) {
      if (b < 252 && out.length < 16) out += ALPHABET[b % 36];
    }
  }
  return out;
}

export type LockOutcome =
  | { ok: true; collectionId: string; created: boolean }
  | { ok: false; step: number | null; message: string };

export async function lockDraftForAccount(
  db: Db,
  accountId: string,
  draftId: string,
  expectedRevision: number,
  now = Date.now(),
): Promise<LockOutcome> {
  const row = await getAccountDraft(db, accountId, draftId);
  if (!row) throw new KeoError('NOT_FOUND');
  if (row.collectionId) {
    return { ok: true, collectionId: row.collectionId, created: false };
  }
  const d = parseDraft({ ...row.body, revision: row.revision });
  if (!d || d.state !== 'draft') throw new KeoError('NOT_FOUND');
  // D32: a self-collection skips the invitation and check code; both on-chain approvals remain.
  const self = d.input.recipientKind === 'self';
  const input = { ...d.input, acknowledged: d.input.acknowledged === true };
  const bad = validateAll(input, now);
  if (bad) return { ok: false, step: bad.step, message: 'One of your answers needs another look.' };
  const eco = computeEconomics(input);
  const deadlineMs = parseLocalDeadline(input.deadlineLocal, input.timeZone);
  if (deadlineMs === null) return { ok: false, step: 1, message: 'Check the closing date.' };
  const deadlineUnix = Math.floor(deadlineMs / 1000);
  const r = await lockAccountDraft(db, {
    ownerId: accountId,
    draftId,
    expectedRevision,
    title: input.title,
    type: input.type,
    asset: ASSET,
    factory: { contractId: FACTORY_CONTRACT, potWasmHash: POT_WASM_HASH },
    amountBase: eco.amountBase,
    goalBase: eco.goalBase,
    expectedMembers: expectedMembersOf(input) as number,
    deadlineUnix,
    enteredMinor: eco.enteredMinor,
    enteredCurrency: input.currency,
    rate: demoRate(input.currency, WEDDING_CAPTURED_AT),
    salt: randomHex32(),
    blinding: randomHex32(),
    publicCode: newPublicCode(),
    selfCollection: self,
    lockedBody: (termsHash, collectionId): Draft & { collectionId: string } => ({
      ...d,
      input: { ...d.input, cover: chosenCover(d.input) },
      state: self ? 'draft' : 'invitation_pending',
      step: 4,
      collectionId,
      frozen: {
        termsHash,
        salt: '',
        amountBase: (eco.amountBase ?? 0n).toString(),
        goalBase: (eco.goalBase ?? 0n).toString(),
        deadlineUnix,
        frozenAt: new Date(now).toISOString(),
      },
    }),
  });
  return { ok: true, collectionId: r.collectionId, created: r.created };
}

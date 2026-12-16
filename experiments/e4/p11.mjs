// Prompt 11 integration proof: two passkey smart accounts (Dorcas, organizer; Nafiu, recipient)
// complete factory.accept and factory.create on Testnet through the restricted sponsor. Local
// harness only: served by server.mjs on http://localhost:5174 (RP ID "localhost").
//
// The page only creates wallets and signs the exact entries the sponsor prepares; everything else
// (offer, transaction, simulation, submission, checks, evidence) happens here. Evidence goes to
// contracts/testnet/evidence/passkey-<run id>.json via the per-run writer (never overwritten).
// Private material (credential IDs, the fixture's state file) stays in .local/ (git-ignored);
// evidence holds public addresses, transaction data and a short hash of each credential ID.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Address, Asset, xdr, scValToNative } from '@stellar/stellar-sdk';
import * as P from './factory-policy.mjs';
import {
  createFactorySponsor,
  simulateCall,
  ledgerNow,
  wasmHashOf,
  server,
  RPC_URL,
} from './factory-sponsor.mjs';
import { canonicalTerms, termsHash, requiredBaseUnits } from './terms.mjs';
import {
  createRunWriter,
  uniqueRunId,
  sourceProvenance,
} from '../../contracts/testnet/evidence-files.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const STATE = new URL('./.local/p11-state.json', import.meta.url);
const HORIZON = 'https://horizon-testnet.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet';
const L = P.FACTORY_LIMITS;
const NATIVE_SAC = Asset.native().contractId(L.network);
const ROLES = { dorcas: 'organizer', nafiu: 'recipient' };
const sha16 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const version = (pkg) =>
  JSON.parse(readFileSync(new URL(`./node_modules/${pkg}/package.json`, import.meta.url))).version;
const json = (v) =>
  JSON.stringify(
    v,
    function (k, x) {
      const raw = this[k];
      return raw instanceof Uint8Array
        ? Buffer.from(raw).toString('hex')
        : typeof x === 'bigint'
          ? String(x)
          : x;
    },
    2,
  );

// Address-credential summaries from a transaction envelope: who authorized which call, and the
// smart account's signer map (sizes only; no assertion bytes are stored).
export function authOf(envelopeB64) {
  const env = xdr.TransactionEnvelope.fromXDR(envelopeB64, 'base64');
  return env.v1.tx.operations[0].body.invokeHostFunctionOp.auth.map((a) => {
    const c = a.credentials.address ?? a.credentials.addressV2;
    if (!c) return { type: a.credentials.type };
    const field = (k) => (c.signature.map ?? []).find((m) => m.key.sym?.toString() === k)?.val;
    return {
      type: a.credentials.type,
      address: Address.fromScAddress(c.address).toString(),
      fn: a.rootInvocation.function.contractFn?.functionName?.toString() ?? null,
      signatureExpirationLedger: c.signatureExpirationLedger,
      contextRuleIds: (field('context_rule_ids')?.vec ?? []).map((v) => v.u32),
      signers: (field('signers')?.map ?? []).map((m) => ({
        kind: m.key.vec?.[0]?.sym?.toString() ?? m.key.type,
        verifier: m.key.vec?.[1] ? Address.fromScVal(m.key.vec[1]).toString() : null,
        // OZ WebAuthn key data: 65-byte uncompressed P-256 key (0x04…) + credential ID bytes.
        publicKeyBytes: m.key.vec?.[2]?.bytes?.value?.length ?? null,
        p256Uncompressed: m.key.vec?.[2]?.bytes?.value?.[0] === 4,
        credentialSha: m.key.vec?.[2]
          ? createHash('sha256')
              .update(Buffer.from(m.key.vec[2].bytes.value.subarray(65)).toString('base64url'))
              .digest('hex')
              .slice(0, 16)
          : null,
        proofBytes: m.val.bytes?.value?.length ?? null,
      })),
    };
  });
}

// dryRun: debugging only (for example with a virtual authenticator). Evidence goes to .local/,
// and submit stops after the read-only enforce-mode checks: nothing is ever sent.
export function createP11(kp, { dryRun = false } = {}) {
  const sponsor = createFactorySponsor(kp);
  const runId = uniqueRunId();
  const writer = createRunWriter(
    dryRun ? new URL('./.local/', import.meta.url).pathname : `${ROOT}contracts/testnet/evidence`,
    'passkey',
    runId,
    (d) => json(d),
  );
  // Private, local-only state: credential IDs and the fixture's blinding stay out of Git.
  const priv = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
  priv.runs = priv.runs ?? {};
  priv.runs[runId] = { wallets: {}, offers: {} };
  const savePriv = () => writeFileSync(STATE, json(priv), { mode: 0o600 });
  savePriv();

  const ev = {
    kind: 'passkey',
    title: 'Prompt 11: real-passkey factory acceptance and creation',
    dryRun,
    fixture: 'TEST FIXTURE. Stellar Testnet only; test USDC has no value; names are role labels.',
    date: new Date().toISOString(),
    network: L.network,
    rpc: RPC_URL,
    source: sourceProvenance(ROOT),
    dependencies: {
      '@stellar/stellar-sdk': version('@stellar/stellar-sdk'),
      'smart-account-kit': version('smart-account-kit'),
      '@simplewebauthn/browser': version('@simplewebauthn/browser'),
      stellarCli: execFileSync(`${ROOT}.tools/bin/stellar`, ['--version'], { encoding: 'utf8' })
        .split('\n')[0]
        .trim(),
      node: process.version,
    },
    authentication: {
      method: 'WebAuthn platform authenticator, user verification required (Touch ID)',
      origin: 'http://localhost:5174',
      rpId: 'localhost',
      browser: null,
      limitations: [
        'Both credentials live on one Mac and one maintainer performs both roles: this shows two separate accounts and credentials, not two independent people or cross-device use.',
        'The RP ID is localhost; these passkeys cannot be used on any hosted origin. A hosted app needs its own RP ID (its domain) and new credentials.',
        'Local harness and sponsor, not the production app, authentication service or sponsor.',
      ],
    },
    factory: L.factory,
    token: L.token,
    sponsor: {
      address: kp.publicKey(),
      treasury: 'GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2',
    },
    policy: {
      ops: L.ops,
      signatureLedgers: L.signatureLedgers,
      accountWasmHash: L.accountWasmHash,
    },
    accounts: [],
    offers: {},
    requests: [],
    txs: [],
    checks: [],
    balances: {},
    pots: [],
  };
  const save = () => writer.write(ev);
  save();

  const check = (name, ok, detail, method) => {
    ev.checks.push({ name, ok: Boolean(ok), method, detail: detail ?? null });
    save();
    return ok;
  };

  async function txFacts(hash) {
    const r = await (await fetch(`${HORIZON}/transactions/${hash}`)).json();
    return {
      successful: r.successful,
      ledger: r.ledger,
      feeCharged: String(r.fee_charged),
      feeAccount: r.fee_account,
      source: r.source_account,
      envelope: r.envelope_xdr,
    };
  }
  async function balances(label) {
    const out = {};
    const s = await (await fetch(`${HORIZON}/accounts/${kp.publicKey()}`)).json();
    out.sponsorXlm = s.balances.find((b) => b.asset_type === 'native').balance;
    for (const a of ev.accounts) {
      out[`${a.role}Xlm`] = await sacBalance(NATIVE_SAC, a.address);
      out[`${a.role}Usdc`] = await sacBalance(L.token, a.address);
    }
    ev.balances[label] = out;
    save();
    return out;
  }
  async function sacBalance(token, id) {
    const { rpc, TransactionBuilder, Operation, Account, BASE_FEE, StrKey } =
      await import('@stellar/stellar-sdk');
    const tx = new TransactionBuilder(
      new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), '0'),
      { fee: BASE_FEE, networkPassphrase: L.network },
    )
      .addOperation(
        Operation.invokeContractFunction({
          contract: token,
          function: 'balance',
          args: [new Address(id).toScVal()],
        }),
      )
      .setTimeout(60)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return `error: ${sim.error.split('\n')[0]}`;
    return String(scValToNative(sim.result.retval));
  }

  async function registerWallet({ role, contractId, credentialId, deployHash, browser }) {
    if (!ROLES[role]) throw new Error('role must be dorcas or nafiu');
    if (ev.accounts.some((a) => a.role === role)) throw new Error(`${role} already registered`);
    if (
      ev.accounts.some((a) => a.address === contractId || a.credentialSha === sha16(credentialId))
    )
      throw new Error('each role needs its own credential and smart account');
    const wasm = await wasmHashOf(contractId);
    const t = await txFacts(deployHash);
    const ok =
      wasm === L.accountWasmHash && t.successful === true && t.feeAccount === kp.publicKey();
    ev.accounts.push({
      role,
      name: role === 'dorcas' ? 'Dorcas' : 'Nafiu',
      partyRole: ROLES[role],
      address: contractId,
      wasmHash: wasm,
      credentialSha: sha16(credentialId),
      deployTx: deployHash,
    });
    ev.txs.push({
      label: `${role} wallet deployment (passkey registration, sponsor-paid)`,
      hash: deployHash,
      ledger: t.ledger,
      feeCharged: t.feeCharged,
      feeAccount: t.feeAccount,
      link: `${EXPLORER}/tx/${deployHash}`,
    });
    if (browser) ev.authentication.browser = String(browser).slice(0, 200);
    priv.runs[runId].wallets[role] = { contractId, credentialId };
    savePriv();
    check(
      `${role} smart account runs the approved account wasm; deployment sponsor-paid`,
      ok,
      `wasm ${wasm.slice(0, 16)}…, fee account ${t.feeAccount.slice(0, 8)}…`,
      'RPC code read and Horizon transaction',
    );
    return { ok, address: contractId };
  }

  // ---- Deterministic test offer (D24 terms, random salt and blinding)
  async function makeOffer(id, { title }) {
    const dorcas = ev.accounts.find((a) => a.role === 'dorcas');
    const nafiu = ev.accounts.find((a) => a.role === 'nafiu');
    if (!dorcas || !nafiu) throw new Error('register both wallets first');
    if (ev.offers[id]) throw new Error(`offer ${id} exists`);
    const now = await ledgerNow();
    const salt = randomBytes(32);
    const blinding = randomBytes(32);
    const deadline = BigInt(now.closeTime + 30 * 86_400);
    const minimum = requiredBaseUnits(2000, 1600); // ₦2,000 at the demo rate ₦1,600 = 1 USDC
    const terms = {
      v: '1',
      network: L.network,
      factory: L.factory,
      token: L.token,
      salt: salt.toString('hex'),
      type: 'minimum',
      amount_base: String(minimum),
      entered_amount: '2000',
      entered_currency: 'NGN',
      demo_rate: '1600',
      expected_members: '10',
      goal_base: String(minimum * 10n),
      deadline: String(deadline),
      title,
      blinding: blinding.toString('hex'),
    };
    const offer = {
      organizer: dorcas.address,
      recipient: nafiu.address,
      token: L.token,
      deadline,
      terms_hash: termsHash(terms),
      salt,
      expires_at: BigInt(now.closeTime + 2 * 86_400),
    };
    sponsor.registerOffer(id, offer, now.closeTime);
    const potAddress = await viewFactory('pot_address', [
      new Address(offer.organizer).toScVal(),
      xdr.ScVal.scvBytes(salt),
    ]);
    ev.offers[id] = {
      offer,
      terms,
      canonicalTerms: canonicalTerms(terms),
      termsNote:
        'Test fixture: the blinding is published on purpose so anyone can recompute terms_hash. Production keeps it private (D24).',
      digest: Buffer.from(await viewFactory('offer_digest', [P.offerScVal(offer)])).toString('hex'),
      predictedPot: potAddress,
      createdAtLedger: now.sequence,
    };
    priv.runs[runId].offers[id] = { terms };
    savePriv();
    save();
    return { id, offer: ev.offers[id] };
  }
  async function viewFactory(fn, args) {
    const { rpc, TransactionBuilder, Operation, Account, BASE_FEE, StrKey } =
      await import('@stellar/stellar-sdk');
    const tx = new TransactionBuilder(
      new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), '0'),
      { fee: BASE_FEE, networkPassphrase: L.network },
    )
      .addOperation(Operation.invokeContractFunction({ contract: L.factory, function: fn, args }))
      .setTimeout(60)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error.split('\n')[0]}`);
    return scValToNative(sim.result.retval);
  }

  // ---- Read-only negative and consistency checks (simulation only, nothing submitted)
  async function expectRefused(name, fn, offer, auth, want) {
    const r = await simulateCall(kp, fn, offer, auth);
    const ok = !r.ok && (!want || r.error === want);
    check(name, ok, r.ok ? 'unexpectedly succeeded' : r.error, 'read-only simulation');
    return ok;
  }
  // Variants of a genuine signed entry. None of them is ever submitted.
  function tamper(signedB64, how, other) {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(signedB64, 'base64');
    const c = e.credentials.address ?? e.credentials.addressV2;
    if (how === 'signature') {
      const signer = c.signature.map.find((m) => m.key.sym?.toString() === 'signers').val.map[0];
      const b = Buffer.from(signer.val.bytes.value);
      b[b.length - 1] ^= 0x01; // one bit of the WebAuthn proof (its signature is the last field)
      signer.val = xdr.ScVal.scvBytes(b);
    } else if (how === 'address') c.address = new Address(other).toScAddress();
    else if (how === 'invocation')
      e.rootInvocation.function.contractFn.args = [P.offerScVal(other)];
    return e;
  }
  async function genuineSignatureChecks(op, offer, signedB64) {
    const other = ev.accounts.find((a) => a.address !== P.expectedSigner(op, offer)).address;
    const changed = { ...offer, deadline: offer.deadline + 1n };
    await expectRefused(
      `${op}: the genuine passkey signature with one bit flipped is refused`,
      op,
      offer,
      [tamper(signedB64, 'signature')],
    );
    await expectRefused(
      `${op}: the genuine passkey signature over changed offer terms (deadline + 1 s) is refused`,
      op,
      changed,
      [tamper(signedB64, 'invocation', changed)],
    );
    await expectRefused(
      `${op}: the genuine passkey signature presented as the other party's authorization is refused`,
      op,
      offer,
      [tamper(signedB64, 'address', other)],
    );
    const genuine = await simulateCall(kp, op, offer, [
      xdr.SorobanAuthorizationEntry.fromXDR(signedB64, 'base64'),
    ]);
    check(
      `${op}: the genuine passkey signature passes enforce-mode simulation`,
      genuine.ok,
      genuine.ok ? `min resource fee ${genuine.minResourceFee}` : genuine.error,
      'read-only simulation (enforce)',
    );
  }

  async function prepare(body) {
    const r = await sponsor.prepare(body);
    ev.requests.push({
      at: new Date().toISOString(),
      event: 'prepare',
      ...body,
      result: r.ok ? 'prepared' : r.error,
      requestId: r.requestId ?? null,
    });
    save();
    return r;
  }

  async function submit(body, ip) {
    const req = sponsor.request(body.requestId);
    if (req?.status === 'prepared' && ['accept', 'create'].includes(req.op)) {
      try {
        P.checkSignedEntry(req.entry, body.signedEntry, (await ledgerNow()).sequence);
        await genuineSignatureChecks(req.op, sponsor.offer(req.offerId), body.signedEntry);
      } catch (e) {
        if (!(e instanceof P.Rejected)) throw e;
      }
    }
    if (dryRun) {
      sponsor.abandon(body.requestId, 'dry run: not submitted');
      return { ok: true, dryRun: true, checks: ev.checks.slice(-4) };
    }
    const before = await balances(`before ${req?.op} ${req?.offerId}`);
    const out = await sponsor.submit(body, ip);
    ev.requests.push({ at: new Date().toISOString(), event: 'submit', ...out });
    save();
    if (out.status === 'success' && !out.replay) await afterSuccess(req, out, before);
    return out;
  }

  async function afterSuccess(req, out, before) {
    const offer = sponsor.offer(req.offerId);
    const t = await txFacts(out.hash);
    const auth = authOf(t.envelope);
    const label = {
      accept: `Nafiu accepts ${req.offerId} (passkey, sponsor-paid)`,
      revoke: `Nafiu revokes ${req.offerId} (passkey, sponsor-paid)`,
      create: `Dorcas creates ${req.offerId} (passkey, sponsor-paid)`,
    }[req.op];
    ev.txs.push({
      label,
      op: req.op,
      offer: req.offerId,
      hash: out.hash,
      ledger: t.ledger,
      feeCharged: t.feeCharged,
      maxFee: out.maxFee,
      minResourceFee: out.minResourceFee,
      instructions: out.instructions,
      feeAccount: t.feeAccount,
      source: t.source,
      auth,
      value: out.value,
      link: `${EXPLORER}/tx/${out.hash}`,
    });
    const after = await balances(`after ${req.op} ${req.offerId}`);
    const signer = P.expectedSigner(req.op, offer);
    check(
      `${req.op} ${req.offerId}: sponsor is source and fee payer`,
      t.feeAccount === kp.publicKey() && t.source === kp.publicKey(),
      `fee ${t.feeCharged} stroops`,
      'Horizon transaction',
    );
    check(
      `${req.op} ${req.offerId}: one address-credential entry from ${signer.slice(0, 8)}…, WebAuthn signer map`,
      auth.length === 1 &&
        auth[0].address === signer &&
        auth[0].fn === req.op &&
        auth[0].signers.length === 1,
      JSON.stringify(auth[0]),
      'transaction envelope',
    );
    const role = ev.accounts.find((a) => a.address === signer).role;
    check(
      `${req.op} ${req.offerId}: user accounts paid nothing (XLM ${before[`${role}Xlm`]} -> ${after[`${role}Xlm`]})`,
      before[`${role}Xlm`] === after[`${role}Xlm`] &&
        before[`${role}Usdc`] === after[`${role}Usdc`],
      null,
      'token balance views',
    );
    const accepted = await viewFactory('is_accepted', [P.offerScVal(offer)]);
    if (req.op === 'accept')
      check(
        `accept ${req.offerId}: factory reports the acceptance stored`,
        accepted === true,
        null,
        'is_accepted view',
      );
    if (req.op === 'revoke')
      check(
        `revoke ${req.offerId}: confirmed on-chain and is_accepted is false (F7)`,
        accepted === false,
        null,
        'transaction success and is_accepted view',
      );
    if (req.op === 'create') await afterCreate(req, out, offer, t, accepted);
    save();
  }

  async function afterCreate(req, out, offer, t, accepted) {
    const pot = out.value;
    const o = ev.offers[req.offerId];
    check(
      `create ${req.offerId}: acceptance consumed`,
      accepted === false,
      null,
      'is_accepted view',
    );
    check(
      `create ${req.offerId}: pot at the predicted address`,
      pot === o.predictedPot,
      pot,
      'return value',
    );
    check(
      `create ${req.offerId}: pot registered`,
      (await viewFactory('is_pot', [new Address(pot).toScVal()])) === true,
      pot,
      'is_pot view',
    );
    const rec = await viewFactory('pot', [new Address(pot).toScVal()]);
    const same = (a, b) => JSON.stringify(json(a)) === JSON.stringify(json(b));
    check(
      `create ${req.offerId}: registry record = offer`,
      rec.organizer === offer.organizer &&
        rec.recipient === offer.recipient &&
        rec.token === offer.token &&
        same(rec.deadline, offer.deadline) &&
        same(rec.terms_hash, offer.terms_hash) &&
        same(rec.salt, offer.salt) &&
        Number(rec.created_ledger) === t.ledger,
      json(rec).replace(/\s+/g, ' '),
      'pot view',
    );
    const potWasm = await wasmHashOf(pot);
    const pinned = Buffer.from(await viewFactory('pot_wasm_hash', [])).toString('hex');
    check(
      `create ${req.offerId}: pot runs the pinned pot wasm`,
      potWasm === pinned,
      potWasm,
      'RPC code read',
    );
    check(
      `create ${req.offerId}: terms_hash recomputes from the canonical terms`,
      termsHash(o.terms).equals(Buffer.from(offer.terms_hash)),
      o.canonicalTerms.length + ' bytes',
      'sha256 of canonical JSON',
    );
    ev.pots.push({ label: 'P11', address: pot, offer, createdLedger: t.ledger });
    await expectRefused(
      `create ${req.offerId} again: duplicate creation refused`,
      'create',
      offer,
      undefined,
      'Error(Contract, #8)',
    );
    await expectRefused(
      `create ${req.offerId}: replaying the consumed passkey-signed entry is refused`,
      'create',
      offer,
      [xdr.SorobanAuthorizationEntry.fromXDR(sponsor.request(req.id).signedEntry, 'base64')],
    );
  }

  async function preChecks(offerId) {
    const offer = sponsor.offer(offerId);
    await expectRefused(
      `before acceptance: create ${offerId} refused (NotAccepted)`,
      'create',
      offer,
      undefined,
      'Error(Contract, #10)',
    );
    const now = await ledgerNow();
    await expectRefused(
      'accept an offer whose expiry has passed is refused',
      'accept',
      { ...offer, expires_at: BigInt(now.closeTime - 1) },
      undefined,
    );
    return ev.checks.slice(-2);
  }
  async function afterAcceptChecks(offerId) {
    const offer = sponsor.offer(offerId);
    await expectRefused(
      `after acceptance: create with changed terms (terms_hash) refused`,
      'create',
      { ...offer, terms_hash: Buffer.alloc(32, 1) },
      undefined,
      'Error(Contract, #10)',
    );
    await expectRefused(
      `after acceptance: create with another recipient refused`,
      'create',
      { ...offer, recipient: offer.organizer },
      undefined,
      'Error(Contract, #10)',
    );
    await expectRefused(
      `after acceptance: a second accept is refused`,
      'accept',
      offer,
      undefined,
      'Error(Contract, #9)',
    );
    return ev.checks.slice(-3);
  }
  async function revokedChecks(offerId) {
    const offer = sponsor.offer(offerId);
    await expectRefused(
      `after revocation: create ${offerId} refused`,
      'create',
      offer,
      undefined,
      'Error(Contract, #10)',
    );
    return ev.checks.slice(-1);
  }
  async function unsupported() {
    const out = [];
    for (const [name, body] of [
      ['release is not sponsored', { op: 'release', offerId: 'main' }],
      ['unknown offer id', { op: 'accept', offerId: 'nope' }],
      ['inherited property name as operation', { op: 'toString', offerId: 'main' }],
    ]) {
      const r = await sponsor.prepare(body);
      out.push(check(`sponsor refuses: ${name}`, !r.ok, r.error, 'live sponsor endpoint'));
    }
    return out;
  }
  function cancelled({ requestId, error }) {
    const req = sponsor.request(requestId);
    const ok = sponsor.abandon(requestId, error);
    check(
      `cancelled biometric approval (${req?.op} ${req?.offerId}): nothing submitted`,
      ok && !req.hash,
      String(error).slice(0, 160),
      'page reported the WebAuthn error; request abandoned unsigned',
    );
    return { ok };
  }
  async function finish() {
    await balances('end');
    const fees = ev.txs.reduce((s, t) => s + BigInt(t.feeCharged), 0n);
    ev.feesTotalStroops = String(fees);
    ev.summary = {
      checks: ev.checks.length,
      passed: ev.checks.filter((c) => c.ok).length,
      failed: ev.checks.filter((c) => !c.ok).map((c) => c.name),
      transactions: ev.txs.length,
    };
    writer.complete(ev);
    return { file: writer.file, summary: ev.summary };
  }

  // Read-only steps run by themselves between the biometric steps, so the maintainer can do all
  // approvals in one sitting: offers and pre-checks once both wallets exist, consistency checks
  // after each confirmed accept or revoke.
  async function walletThenSetup(body) {
    const r = await registerWallet(body);
    if (ev.accounts.length === 2 && !ev.offers.main) {
      await makeOffer('main', { title: "Nafiu's Wedding" });
      await makeOffer('revocable', { title: "Nafiu's Wedding (revocation check)" });
      await preChecks('main');
      await unsupported();
    }
    return r;
  }
  async function submitThenCheck(body, ip) {
    const req = sponsor.request(body.requestId);
    const out = await submit(body, ip);
    if (out.status === 'success' && !out.replay && !dryRun) {
      if (req.op === 'accept' && req.offerId === 'main') await afterAcceptChecks('main');
      if (req.op === 'revoke') await revokedChecks(req.offerId);
    }
    return out;
  }

  return {
    runId,
    file: writer.file,
    walletThenSetup,
    submitThenCheck,
    state: () => ({
      runId,
      accounts: ev.accounts,
      offers: Object.fromEntries(
        Object.entries(ev.offers).map(([k, v]) => [k, { ...v, offer: JSON.parse(json(v.offer)) }]),
      ),
      checks: ev.checks,
      txs: ev.txs.map(({ label, hash, ledger, feeCharged }) => ({
        label,
        hash,
        ledger,
        feeCharged,
      })),
      wallets: priv.runs[runId].wallets,
    }),
    registerWallet,
    makeOffer,
    prepare,
    submit,
    resolve: (id) => sponsor.resolve(id),
    cancelled,
    preChecks,
    afterAcceptChecks,
    revokedChecks,
    unsupported,
    finish,
  };
}

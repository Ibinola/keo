// Prompt 11 signing page. Creates the two passkey wallets and signs, with the matching passkey,
// exactly the authorization entry the local sponsor prepared. It never builds or submits a
// transaction. Every approval shows who is acting, what is approved and what it does first.
import { SmartAccountKit } from 'smart-account-kit';
import { xdr, Address, scValToNative } from '@stellar/stellar-sdk';

const kit = new SmartAccountKit({
  rpcUrl: 'https://soroban-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1', // stellar-accounts v0.8.0
  webauthnVerifierAddress: 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
  relayerUrl: `${location.origin}/relay`, // E5 sponsor: wallet deployment only
  rpName: 'Keo P11 test',
});
const NAMES = { dorcas: 'Dorcas (organizer)', nafiu: 'Nafiu (recipient)' };
const $ = (id) => document.getElementById(id);
const out = (window.keoP11 = { steps: [] });
const log = (msg, data) => {
  out.steps.push({ msg, data });
  $('log').textContent += `\n${msg}${data ? ' ' + JSON.stringify(data) : ''}`;
};
const post = async (path, body) =>
  (await fetch(path, { method: 'POST', body: JSON.stringify(body ?? {}) })).json();
const state = async () => (await fetch('/p11/state')).json();

async function createWallet(role) {
  log(`${NAMES[role]}: creating a passkey (Touch ID registers a new credential)…`);
  try {
    const r = await kit.createWallet(
      'Keo P11 test',
      `${role === 'dorcas' ? 'Dorcas' : 'Nafiu'} (Keo P11 test)`,
      {
        autoSubmit: true,
      },
    );
    if (!r.submitResult?.success)
      return log(`${role} deploy failed`, { error: r.submitResult?.error });
    const reg = await post('/p11/wallet', {
      role,
      contractId: r.contractId,
      credentialId: r.credentialId,
      deployHash: r.submitResult.hash,
      browser: navigator.userAgent,
    });
    log(`${role} wallet`, {
      contractId: r.contractId,
      hash: r.submitResult.hash,
      verified: reg.ok,
      error: reg.error,
    });
  } catch (e) {
    log(`${role} wallet creation failed`, {
      name: e.name,
      error: String(e.message ?? e).slice(0, 300),
    });
  }
}

// Decodes the entry locally so the review shows what the passkey will actually sign.
function describe(entryB64) {
  const e = xdr.SorobanAuthorizationEntry.fromXDR(entryB64, 'base64');
  const c = e.credentials.address ?? e.credentials.addressV2;
  const fn = e.rootInvocation.function.contractFn;
  const offer = scValToNative(fn.args[0]);
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  return {
    signer: Address.fromScAddress(c.address).toString(),
    contract: Address.fromScAddress(fn.contractAddress).toString(),
    function: fn.functionName.toString(),
    expiresAtLedger: c.signatureExpirationLedger,
    offer: {
      organizer: offer.organizer,
      recipient: offer.recipient,
      token: offer.token,
      deadline: new Date(Number(offer.deadline) * 1000).toISOString(),
      expires_at: new Date(Number(offer.expires_at) * 1000).toISOString(),
      terms_hash: hex(offer.terms_hash),
      salt: hex(offer.salt),
    },
    subInvocations: e.rootInvocation.subInvocations.length,
  };
}

async function review(role, op, offerId) {
  const s = await state();
  const w = s.wallets[role];
  if (!w) return log(`${role}: no wallet yet`);
  const prep = await post('/p11/prepare', { op, offerId });
  if (!prep.ok) return log(`${op} ${offerId}: sponsor refused`, { error: prep.error });
  const d = describe(prep.entry);
  const mine = d.signer === w.contractId;
  $('review').hidden = false;
  $('who').textContent = `Acting as ${NAMES[role]} (${w.contractId}).`;
  $('what').textContent =
    `Approving factory.${d.function} for offer "${offerId}" on the Keo Testnet factory ${d.contract}. ` +
    'Touch ID authorizes one Testnet operation; it does not create a credential. The sponsor pays the fee.';
  $('detail').textContent = JSON.stringify(d, null, 2);
  $('mismatch').hidden = mine;
  $('approve').disabled = !mine;
  $('approve').onclick = () => approve(role, w, prep);
  $('cancel').onclick = async () => {
    $('review').hidden = true;
    log(
      `${op} ${offerId}: declined on the review screen`,
      await post('/p11/cancelled', {
        requestId: prep.requestId,
        error: 'declined before biometric prompt',
      }),
    );
  };
}

async function approve(role, w, prep) {
  $('approve').disabled = true;
  try {
    await kit.connectWallet({ credentialId: w.credentialId, contractId: w.contractId });
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(prep.entry, 'base64');
    // Internal kit helper (0.11.1): picks the on-chain context rule that holds this passkey.
    const contextRuleIds = await kit.resolveConnectedContextRuleIds(entry, w.credentialId, {});
    log(`${role}: waiting for Touch ID (${prep.op})…`, { contextRuleIds });
    let signed;
    try {
      signed = await kit.signAuthEntry(prep.entry, {
        credentialId: w.credentialId,
        expiration: prep.expiration,
        contextRuleIds,
      });
    } catch (e) {
      const error = `${e.name ?? 'Error'}: ${String(e.message ?? e).slice(0, 200)}`;
      log(
        `${prep.op}: biometric approval cancelled or failed; nothing submitted`,
        await post('/p11/cancelled', { requestId: prep.requestId, error }),
      );
      return;
    }
    log(`${prep.op}: signed; sponsor checking and submitting…`);
    const r = await post('/p11/submit', { requestId: prep.requestId, signedEntry: signed });
    log(`${prep.op} result`, r);
  } catch (e) {
    log(`${prep.op} failed`, { name: e.name, error: String(e.message ?? e).slice(0, 300) });
  } finally {
    $('review').hidden = true;
  }
}

for (const b of document.querySelectorAll('[data-wallet]'))
  b.onclick = () => createWallet(b.dataset.wallet);
for (const b of document.querySelectorAll('[data-op]'))
  b.onclick = () => review(b.dataset.role, b.dataset.op, b.dataset.offer);

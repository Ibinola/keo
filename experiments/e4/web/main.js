// E4: a real WebAuthn passkey controls an OpenZeppelin smart account (smart-account-kit 0.11.1)
// that pays a pot member's W address. Fees go through the local E5 sponsor at /relay.
import { SmartAccountKit } from 'smart-account-kit';

const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const MEMBER_1 = 'WBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU4AAAAAAAAAAAAENC6';

const kit = new SmartAccountKit({
  rpcUrl: 'https://soroban-testnet.stellar.org',
  networkPassphrase: 'Test SDF Network ; September 2015',
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1', // stellar-accounts v0.8.0
  webauthnVerifierAddress: 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
  relayerUrl: `${location.origin}/relay`,
  rpName: 'Keo experiment',
});

const logEl = document.getElementById('log');
const state = (window.keoE4 = { contractId: null, credentialId: null, steps: [] });
const log = (msg, data) => {
  state.steps.push({ msg, data });
  logEl.textContent += `\n${msg}${data ? ' ' + JSON.stringify(data, (k, v) => (typeof v === 'bigint' ? v.toString() : v)) : ''}`;
};
const ready = (r) => {
  state.contractId = r.contractId;
  state.credentialId = r.credentialId ?? state.credentialId;
  document.getElementById('pay').disabled = false;
  log('wallet', { contractId: state.contractId, credentialId: state.credentialId });
};

document.getElementById('create').onclick = async () => {
  try {
    const r = await kit.createWallet('Keo experiment', `e4-${Date.now()}`, { autoSubmit: true });
    log('deploy', {
      success: r.submitResult?.success,
      hash: r.submitResult?.hash,
      error: r.submitResult?.error,
    });
    if (r.submitResult?.success) ready(r);
  } catch (e) {
    log('create failed', { error: String(e.message ?? e) });
  }
};
document.getElementById('connect').onclick = async () => {
  try {
    ready(await kit.connectWallet({ prompt: true }));
  } catch (e) {
    log('connect failed', { error: String(e.message ?? e) });
  }
};
document.getElementById('pay').onclick = async () => {
  try {
    const r = await kit.transfer(USDC, MEMBER_1, 0.005);
    log('payment', { success: r.success, hash: r.hash, error: r.error });
  } catch (e) {
    log('payment failed', { error: String(e.message ?? e) });
  }
};

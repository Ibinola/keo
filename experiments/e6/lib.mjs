// Pure funding logic for E6: integer amounts and the grant policy. No network, no SDK.
// Throwaway: the production funding service is a later task.

export const DECIMALS = 7;

// "1.5" -> 15000000n. Strict: digits with an optional fraction of at most `decimals` digits. No floats, no signs.
export function parseUnits(text, decimals = DECIMALS) {
  if (typeof text !== 'string' || !/^\d+(\.\d+)?$/.test(text))
    throw new Error(`invalid amount: ${text}`);
  const [whole, frac = ''] = text.split('.');
  if (frac.length > decimals) throw new Error(`more than ${decimals} decimals: ${text}`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}

export function formatUnits(units, decimals = DECIMALS) {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const base = 10n ** BigInt(decimals);
  return `${neg ? '-' : ''}${abs / base}.${(abs % base).toString().padStart(decimals, '0')}`;
}

// Defaults for the hosted demo. The amount is overridable so tests and live runs can use tiny values.
export const DEFAULT_LIMITS = {
  amount: parseUnits('5'), // per grant
  perWalletLifetime: 1, // one grant per wallet, ever
  perIpPerDay: 3,
  globalPerDay: 40,
  reserveFloor: parseUnits('20'), // treasury never grants below this balance (kept for faucet-less emergencies)
};

const DAY = 86_400_000;

// In-memory (JSON-serialisable) grant ledger. reserve() is synchronous, so two concurrent requests for the
// same wallet cannot both pass; the pending amount counts against the treasury until commit or release.
export class GrantLedger {
  constructor(limits = DEFAULT_LIMITS, state) {
    this.limits = limits;
    this.state = state ?? { wallets: {}, events: [] }; // events: { t, ip, wallet } for granted or pending
  }

  pendingTotal() {
    return Object.values(this.state.wallets)
      .filter((w) => w.status === 'pending')
      .reduce((a, w) => a + BigInt(w.amount), 0n);
  }

  reserve({ wallet, ip, now = Date.now(), treasuryBalance }) {
    const L = this.limits;
    const prior = this.state.wallets[wallet];
    if (prior?.status === 'granted')
      return { ok: false, reason: 'duplicate-wallet', hash: prior.hash };
    if (prior?.status === 'pending') return { ok: false, reason: 'in-progress' };
    const recent = this.state.events.filter((e) => now - e.t < DAY);
    if (recent.filter((e) => e.ip === ip).length >= L.perIpPerDay)
      return { ok: false, reason: 'ip-limit' };
    if (recent.length >= L.globalPerDay) return { ok: false, reason: 'global-limit' };
    const available = BigInt(treasuryBalance) - this.pendingTotal();
    if (available - L.amount < L.reserveFloor) return { ok: false, reason: 'treasury-low' };
    this.state.wallets[wallet] = { status: 'pending', amount: String(L.amount), t: now };
    this.state.events.push({ t: now, ip, wallet });
    return { ok: true, amount: L.amount };
  }

  commit(wallet, hash) {
    Object.assign(this.state.wallets[wallet], { status: 'granted', hash });
  }

  // A failed send frees the wallet and the quota it used, so a retry is allowed.
  release(wallet) {
    delete this.state.wallets[wallet];
    this.state.events = this.state.events.filter((e) => e.wallet !== wallet);
  }
}

// One grant. `treasury` = { balance(): Promise<bigint>, send(wallet, amount): Promise<hash> }.
export async function requestGrant({ ledger, treasury, wallet, ip, now }) {
  if (!/^[GC][A-Z2-7]{55}$/.test(wallet)) return { ok: false, reason: 'invalid-wallet' };
  const r = ledger.reserve({ wallet, ip, now, treasuryBalance: await treasury.balance() });
  if (!r.ok) return r;
  try {
    const hash = await treasury.send(wallet, r.amount);
    ledger.commit(wallet, hash);
    return { ok: true, hash, amount: r.amount };
  } catch (e) {
    ledger.release(wallet);
    return { ok: false, reason: 'send-failed', error: String(e.message ?? e).slice(0, 200) };
  }
}

# Network fees: why new wallets are refused

Measured 22 December 2026 with read-only simulations and public network settings. Nothing was signed by a sponsor or sent. No fee cap was changed.

## Finding

A new wallet is quoted about 32 test XLM against Keo's 0.11 XLM cap. Over 99.9% of it is **rent**: what Stellar charges to keep new entries stored. Testnet holds more contract data than its target size, and above the target the rent rate climbs very steeply. This is a network condition, not a fault in the wallet call.

| Reading (UTC)              | Ledger    | Quote (XLM) |
| -------------------------- | --------- | ----------- |
| 16 Dec, charged, not quote | 6,278,570 | 0.043       |
| 20 Dec, charged, not quote | 6,347,932 | 0.070       |
| 22 Dec 12:15               | 6,383,615 | 14.15       |
| 22 Dec 13:45               | 6,384,697 | 22.70       |
| 22 Dec 15:15               | 6,385,778 | 29.93       |
| 22 Dec, this investigation | 6,386,120 | 32.25       |

The 12:15 to 15:15 rows come from the phone-test monitor, which runs the same enforce-mode simulation as the sponsor.

## Breakdown

At ledger 6,386,120, with a throwaway key:

| Part                               | XLM       | Note                                                                     |
| ---------------------------------- | --------- | ------------------------------------------------------------------------ |
| `SignerData` entry, 312 bytes      | 9.19      | rent, 7-day minimum lifetime                                             |
| `ContextRuleData` entry, 284 bytes | 8.36      | rent                                                                     |
| Contract instance, 220 bytes       | 6.48      | rent                                                                     |
| `SignerLookup` entry, 136 bytes    | 4.00      | rent                                                                     |
| Nonce, 76 bytes                    | 0.007     | temporary rent                                                           |
| **Rent**                           | **28.04** |                                                                          |
| CPU, reads, writes, size           | ~0.001    | 3.05 million instructions, estimated from rates                          |
| Simulation margin                  | ~4.21     | the quote is 1.150 times the rent; unused rent margin should be refunded |

The model reproduces the quote at four wallet sizes with the same 1.150 ratio. Inclusion fees are normal (100 stroops).

Ruled out: no entry needs restoring, and no shared code is being extended. The account code, verifier code and verifier instance each have about 3.1 million ledgers left (about 180 days), so this is not finding F3 in [assurance.md](assurance.md).

## Why the rate jumped

Rent for a persistent entry is `bytes × rate per KB × ledgers / (1024 × 1215)`. The rate depends on the average size of live contract data:

- Below target: rises gently from a floor of 1,000 to 10,000 stroops.
- Above target: the slope is 5,000 times steeper.

Testnet's target is 7.000 GB and the average was 7.157 GB, 2.2% over. That gives 3,028,585 stroops per KB, about 680 times the rate implied by the 16 December deployments. The newest sample was higher than the average, so the quote was still rising.

## Can Keo reduce it?

Not enough to fit the cap.

- The cap fits only when the rate is about 10,200 or less, meaning Testnet at or below its target.
- Keeping only the wallet's instance entry would still cost about 4.0 XLM. No smaller wallet fits.
- Extending or restoring shared code in advance would not help, because neither is being charged.
- Splitting the deployment does not remove the entries, so it does not remove the rent.

The structural exposure is real, though: a fixed cap meets a price that can move by hundreds of times. Refusing is the right result, since the cap protected the sponsor here. Worth designing later, separately:

- Show "the network is too expensive right now" instead of a general refusal, and check the rate before asking for a passkey.
- Create a wallet only when someone is about to accept or pay, not at sign-up.
- Compare with a classic Stellar account, which holds no contract entries but would need a different passkey design.

Other sponsored steps are affected too. Any step that creates or extends contract entries pays this rate: a new wallet's first signature extended two entries on 20 December, and `create` stores a pot for 180 days. Raising only the wallet cap would not restore the full flow.

## What could end it

- Testnet's live data falls below target as unused entries expire, or its operators raise the target. Third-party reports describe a target increase around 25 October; they disagree on the figures. The live target today is 7 GB.
- A Testnet reset would also end it, but would erase Keo's contracts and evidence. Stellar's [networks page](https://developers.stellar.org/docs/networks) lists no more resets in 2026 and no 2027 dates.

There is no date Keo can rely on.

## Mainnet

These figures use Mainnet's own settings, read at ledger 66,132,564. They are estimates. Keo has not run on Mainnet, and it stays Testnet only.

| Mainnet live data                 | Wallet cost (XLM) | Quote with margin (XLM) |
| --------------------------------- | ----------------- | ----------------------- |
| Now: 1.656 GB, 55% of 3 GB target | 0.16              | 0.18                    |
| 80% of target                     | 0.73              | 0.84                    |
| At target                         | 1.59              | 1.83                    |
| 1% over target                    | 216               | 248                     |

- Mainnet is at its lowest rent rate today. Its minimum lifetime for new entries is about 17 times Testnet's (2,073,600 ledgers against 120,960), so a wallet costs more there than Testnet's normal price while lasting about 17 times longer.
- The present 0.11 XLM cap would refuse new wallets on Mainnet even at the lowest rate. Mainnet needs its own caps, set from Mainnet simulations.
- The same steep curve applies above target. A sponsor there needs a rate check, a pause and a budget, not just a larger cap.
- The table covers wallet creation only. Collections, payments, renewals and contract uploads are not estimated.

## Check before activation

Testnet must average at or below its target. This only reads public settings:

```bash
.tools/bin/stellar network settings --internal --rpc-url https://soroban-testnet.stellar.org --network-passphrase 'Test SDF Network ; September 2015' | node -e 'const e=Object.assign({},...JSON.parse(require("fs").readFileSync(0)).updated_entry),w=Object.entries(e).find(([k])=>k.includes("window"))[1].map(Number),t=Number(e.contract_ledger_cost_v0.soroban_state_target_size_bytes),a=w.reduce((x,y)=>x+y)/w.length;console.log((a/t*100).toFixed(2)+"% of target:",a<=t?"at or below, run a wallet simulation":"above, do not activate")'
```

Then confirm with an enforce-mode wallet simulation at or below 1,100,000 stroops. The sponsor repeats that check before every signature.

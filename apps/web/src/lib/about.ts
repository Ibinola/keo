// What is real in this version, in one list. The "About this demo" page shows it and the README
// table repeats it; a test keeps the two in step.
export type Source = 'simulated' | 'recorded' | 'live' | 'local' | 'built' | 'missing';

export interface RealityRow {
  what: string;
  source: Source;
  detail: string;
}

export const REALITY: readonly RealityRow[] = [
  {
    what: 'Practice runs and example collections',
    source: 'simulated',
    detail:
      'You play every person and the payments are made up. Kept in your browser. No transaction exists, so no hash is shown.',
  },
  {
    what: 'Naira, pound, dollar and euro figures',
    source: 'simulated',
    detail:
      'Estimates. Practice runs use fixed example rates. A collection in an account uses a dated daily rate from ExchangeRate-API, which is off in the local demo. Keo moves test USDC only.',
  },
  {
    what: 'Passkey accounts and saved drafts',
    source: 'local',
    detail: 'Working code. An account you create is stored in this copy’s own database.',
  },
  {
    what: 'Factory and collection contracts',
    source: 'live',
    detail:
      'Deployed on Stellar Testnet. The repository has a command that reads their current state.',
  },
  {
    what: 'Acceptance, opening, payment and payout',
    source: 'recorded',
    detail:
      'Run with passkey wallets in earlier local builds. The repository has a command that checks all eight again. Your practice run does not create them.',
  },
  {
    what: 'A whole collection on the hosted beta',
    source: 'recorded',
    detail:
      'Accepted, opened, paid by two members and paid out twice on 22 December. The six transactions are in the README. The beta needs an invitation.',
  },
  {
    what: 'Matching a payment to a member',
    source: 'recorded',
    detail:
      'The member number is in the recorded transfer events. The part of Keo that reads them is off in the local demo.',
  },
  {
    what: 'WhatsApp progress summary',
    source: 'built',
    detail:
      'On the page of an open collection, for its organizer. Keo prepares the text; you send it yourself. The local demo cannot open a real collection, so it does not appear there.',
  },
  {
    what: 'Bank transfers, naira payouts and Mainnet',
    source: 'missing',
    detail: 'Not built. Everything uses test money with no value.',
  },
  {
    what: 'Recovering a lost passkey',
    source: 'missing',
    detail: 'Not built. Losing the passkey means losing that test account.',
  },
];

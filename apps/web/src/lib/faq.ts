// Shared FAQ content for the homepage section and /faq. Plain language first; `more` holds the
// optional deeper explanation. Everything here describes the current test version honestly:
// features that are not built yet are said to be coming, never described as working.

export interface FaqItem {
  id: string;
  q: string;
  a: readonly string[];
  more?: readonly string[];
  group: 'basics' | 'money' | 'safety' | 'technology';
}

export const FAQ_GROUPS: Record<FaqItem['group'], string> = {
  basics: 'The basics',
  money: 'Contributions and money',
  safety: 'Recipients and privacy',
  technology: 'Technology and this test version',
};

export const FAQ: readonly FaqItem[] = [
  {
    id: 'what-is-keo',
    group: 'basics',
    q: 'What is Keo?',
    a: [
      'Keo helps a group collect money for someone. One person sets up a collection, shares a link, and everyone can see contributions come in. When it is time, the money goes to the person it was collected for, and only to them.',
    ],
    more: [
      'This is an early test version on the Stellar test network. You can explore a demonstration without an account, or create an account with a passkey. On a Keo server connected to the test network, that account can run a collection with test money.',
    ],
  },
  {
    id: 'who-can-create',
    group: 'basics',
    q: 'Who can create a collection?',
    a: [
      'Anyone with a Keo account can start one, for a wedding, a birthday, family support or a community project. Everything in this version runs on test money.',
    ],
  },
  {
    id: 'self-or-other',
    group: 'basics',
    q: 'Can I collect for myself or for someone else?',
    a: [
      'Both. Usually you collect for someone else, like Dorcas collecting for Nafiu’s wedding. You can also name yourself as the recipient, and Keo shows clearly that the organizer and recipient are the same person.',
    ],
  },
  {
    id: 'more-or-less',
    group: 'money',
    q: 'Can someone contribute more or less than asked?',
    a: [
      'It depends on the type of collection. Fixed asks everyone for the same amount. Minimum sets a floor and welcomes more. Flexible lets people give what they choose.',
      'Keo guides each person to the right amount, but money sent from outside the app can still arrive as a different amount. Keo never hides it: it records the payment and labels it, for example as below the minimum or more than asked.',
    ],
  },
  {
    id: 'below-minimum',
    group: 'money',
    q: 'What happens if someone gives below the minimum?',
    a: [
      'Their payment is kept and counted in the total. They are shown as below the minimum until their payments add up to it; they can add more at any time before the collection closes, except while the organizer has paused contributions.',
    ],
  },
  {
    id: 'paused',
    group: 'money',
    q: 'What does “Contributions paused” mean?',
    a: [
      'The organizer has stopped new payments through Keo for a while and can resume them before the closing date. Payments already submitted can still arrive and count, and so does test USDC someone sends straight to the collection’s account, which Keo cannot stop. The recipient, the closing date and who can send the money stay the same.',
    ],
  },
  {
    id: 'goal-exceeded',
    group: 'money',
    q: 'What happens when a goal is exceeded?',
    a: [
      'Nothing goes wrong. A goal is there to motivate the group. It never caps contributions and never blocks sending the money to the recipient. Everything collected goes to them.',
    ],
  },
  {
    id: 'abroad',
    group: 'money',
    q: 'Can I contribute from another country?',
    a: [
      'People can join the same online collection from different countries. Each person sees the agreed test USDC amount, with optional local currency estimates. In a collection in your account, those estimates use a daily reference rate and show its date and source. The examples on the homepage and in the demo use fixed, illustrative rates. None of them are bank transfers, cash-outs or an offer to exchange money.',
    ],
  },
  {
    id: 'naira',
    group: 'money',
    q: 'Does Keo support naira payments?',
    a: [
      'Not yet. Keo shows naira as an estimate so amounts are easy to understand, but it does not take bank transfers, exchange currencies or pay out naira. In this test version contributions are in test USDC only.',
    ],
  },
  {
    id: 'see-amounts',
    group: 'safety',
    q: 'Who can see individual contribution amounts?',
    a: [
      'The organizer sees each member’s amount so they can keep track. Each contributor sees their own. The recipient sees how many people contributed and the totals, not who gave what. Anyone opening the shared link sees who organizes the collection, who receives the money, what is asked and the total.',
    ],
    more: [
      'Payments are recorded on the Stellar network, and records there can be read publicly by anyone who knows where to look. Keo keeps names and personal details off the network, but it does not claim payments are anonymous.',
    ],
  },
  {
    id: 'change-recipient',
    group: 'safety',
    q: 'Can the organizer change the recipient?',
    a: [
      'No. The recipient accepts the collection before it opens, and from then on the recipient and the rules are locked. Whoever sends the money out, it can only go to that recipient.',
    ],
  },
  {
    id: 'who-can-send',
    group: 'safety',
    q: 'Who can send the money to the recipient, and when?',
    a: [
      'Before the closing date, only the organizer can send the first payout. After the first payout or the closing date, anyone can send what is left, which helps if money arrives late or the organizer is away. In every case it goes only to the agreed recipient.',
    ],
    more: [
      'Only a successful payout of more than zero opens sending to everyone early. Sending when nothing has been collected, or a payout that fails, changes nothing. This is a test version, and Keo cannot promise that no problem will ever occur.',
    ],
  },
  {
    id: 'usdc',
    group: 'technology',
    q: 'What is USDC?',
    a: [
      'USDC is a digital dollar issued by Circle. One USDC is designed to be worth one US dollar. Keo uses a test version of it, which has no real value.',
    ],
  },
  {
    id: 'stellar',
    group: 'technology',
    q: 'What is Stellar?',
    a: [
      'Stellar is a public payment network. Keo uses it to hold each collection and to make sure the money can only be sent to the agreed recipient. You do not need to know anything about it to use Keo.',
    ],
    more: [
      'This version runs on the Stellar test network, which works like the real one but uses money with no value. Each collection and payment made there has a public record that can be opened as proof; the demonstration on this site is made-up data, so it has none.',
    ],
  },
  {
    id: 'passkey',
    group: 'technology',
    q: 'What is a passkey?',
    a: [
      'A passkey lets you approve things with your fingerprint, face or phone PIN instead of a password. Your device or password manager keeps it; Keo never receives it. Keo uses it to sign you in, and asks for it again, separately, each time you accept, pay or send money. The demonstration does not need one.',
    ],
  },
  {
    id: 'delayed',
    group: 'technology',
    q: 'What happens if payment confirmation is delayed?',
    a: [
      'Keo shows “Taking longer than usual” and keeps checking. It never shows a payment as complete until the network confirms it. If you see that message, please do not pay again; wait for the result.',
    ],
  },
  {
    id: 'real-money',
    group: 'technology',
    q: 'Is this real money?',
    a: [
      'No. This version uses the Stellar test network and test USDC, which have no value. The demonstration on this site uses made-up data, and nothing you do in it sends money.',
    ],
  },
  {
    id: 'name',
    group: 'basics',
    q: 'What does Keo mean, and how do I say it?',
    a: [
      'We say “KEH-oh”. Keo takes its name from three Nigerian words for gift — Kyauta in Hausa, Ẹ̀bùn in Yorùbá and Onyinye in Igbo. The open circle represents the group and the gold dot represents the gift.',
    ],
  },
];

// The short answers follow the landing page's fictional wedding.
export const LANDING_FAQ: readonly FaqItem[] = [
  {
    id: 'who-can-send',
    group: 'safety',
    q: 'What if Dorcas is busy or cannot be reached?',
    a: [
      'Once the closing date has passed, anyone can send the money, and it still goes only to Nafiu. Before then, Dorcas needs to make the first payout.',
    ],
  },
  {
    id: 'see-amounts',
    group: 'safety',
    q: 'What can someone with the link see?',
    a: [
      'Who is organizing, who it is for, what is asked and the total so far. Dorcas can see individual names and amounts. The shared page leaves them out.',
      'In the beta, payments are recorded on a public test network, so we do not promise anonymity.',
    ],
  },
  {
    id: 'more-or-less',
    group: 'money',
    q: 'What if someone pays more, less or late?',
    a: [
      'Keo counts what arrives. Money sent straight to the collection counts without a name. After the closing date Keo stops taking new contributions. Money that still arrives can only go to Nafiu.',
    ],
  },
  {
    id: 'real-money',
    group: 'technology',
    q: 'Is this real money?',
    a: [
      'No. The practice demo uses pretend money and stays in this browser. The invitation-only beta uses test USDC on the Stellar test network. Neither takes bank payments or pays out to a bank.',
    ],
  },
  {
    id: 'naira',
    group: 'money',
    q: 'Are the naira amounts exact?',
    a: [
      'They are estimates. Keo counts in digital dollars and shows what that is worth in naira. The example here uses a fixed practice rate.',
    ],
  },
];

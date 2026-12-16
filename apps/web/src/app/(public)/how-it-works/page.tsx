import type { Metadata } from 'next';
import { PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'How it works' };

const STEPS = [
  {
    title: 'Set up the collection',
    body: 'Choose Fixed, Minimum or Flexible, set the amount and say who the money is for.',
  },
  {
    title: 'The recipient accepts',
    body: 'The person receiving the money accepts on their own phone. Only then is the collection opened.',
  },
  {
    title: 'Share the link',
    body: 'Send the link to your group. Everyone sees the same list, which updates itself as people pay.',
  },
  {
    title: 'Send it to the right person',
    body: 'When you are ready, release the money. It can only go to the recipient who accepted.',
  },
];

export default function HowItWorks() {
  return (
    <div
      className="k-container k-container--default k-stack"
      style={{ ['--gap' as string]: 'var(--space-6)' }}
    >
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
        <p className="k-eyebrow">How it works</p>
        <h1>Four steps from first message to final payout</h1>
      </div>
      <ol className="k-steps">
        {STEPS.map((s, i) => (
          <li key={s.title} className="k-steps__item">
            <span className="k-steps__num k-num" aria-hidden>
              {i + 1}
            </span>
            <div>
              <h2 className="k-steps__title">{s.title}</h2>
              <p className="k-muted">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <PreviewNotice>
        Early version of this page. The full explanation arrives with the homepage in the next
        build.
      </PreviewNotice>
    </div>
  );
}

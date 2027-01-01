import type { Metadata } from 'next';
import Link from 'next/link';
import { LinkButton } from '../../../components/ui/Button';
import { betaComparison, betaNotice } from '../../../lib/beta-intro';

export const metadata: Metadata = { title: 'The Keo beta' };

export default function Beta() {
  return (
    <div className="k-container k-stack k-entry">
      <h1>The beta is by invitation</h1>
      <p className="k-entry__lead">
        A small group is trying Keo with their own accounts on a public test network.
      </p>
      <table role="table" className="k-beta-compare" aria-label="Practice demo and beta compared">
        <thead>
          <tr>
            <th scope="col">Feature</th>
            <th scope="col">Practice demo</th>
            <th scope="col">Beta</th>
          </tr>
        </thead>
        <tbody>
          {betaComparison.map(([feature, practice, beta]) => (
            <tr key={feature}>
              <th scope="row">{feature}</th>
              <td data-label="Practice">{practice}</td>
              <td data-label="Beta">{beta}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{betaNotice}</p>
      <div className="k-row">
        <LinkButton href="/start">Try the practice demo</LinkButton>
        <Link className="k-tap" href="/sign-in">
          I have an invitation
        </Link>
      </div>
    </div>
  );
}

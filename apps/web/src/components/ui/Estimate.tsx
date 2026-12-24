// An estimate at the daily rate always carries its date and source (F16, D73). The link and its
// words are what the provider asks for on every page that uses its rates.
import { RATE_PROVIDER } from '@keo/shared';
import { ESTIMATE_UNAVAILABLE, type Estimate } from '../../lib/estimates';

export function RateSource({ asOf }: { asOf: string | null }) {
  if (asOf === null) return <>1 test USDC is shown as 1 US dollar</>;
  return (
    <>
      Rate of {asOf} (WAT).{' '}
      <a className="k-rate-link" href={RATE_PROVIDER.url} target="_blank" rel="noopener noreferrer">
        {RATE_PROVIDER.attribution}
      </a>
    </>
  );
}

/** "About ₦1,748.65" with where the rate comes from, or "Estimate unavailable". */
export function EstimateLine({ e }: { e: Estimate | null }) {
  if (!e) return <>{ESTIMATE_UNAVAILABLE}</>;
  return (
    <>
      <span className="k-num">About {e.text}</span>
      <span className="k-rate-source">
        <RateSource asOf={e.asOf} />
      </span>
    </>
  );
}

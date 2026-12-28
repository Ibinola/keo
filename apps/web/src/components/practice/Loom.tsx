import { clothFor, type ClothFacts } from '@keo/shared';

const patterns = [0, 1, 2, 0, 3, 0, 2, 1, 0, 2, 5, 0, 2, 1, 0, 6, 2, 4, 2];

function FoldedGift() {
  return (
    <div className="k-loom-gift">
      <svg viewBox="0 0 64 34" focusable="false">
        <path fill="none" stroke="#e3a53b" strokeWidth="4" d="M31 17 19 32M33 17l13 14" />
        <path d="M32 17C22 0 4 0 5 11s18 11 27 6c9 5 26 5 27-6S42 0 32 17Z" />
        <circle cx="32" cy="17" r="4.5" />
      </svg>
    </div>
  );
}

function caption(m: ReturnType<typeof clothFor>) {
  if (m.form === 'gift')
    return 'The cloth stays folded after the first payout, even if more money arrives.';
  if (!m.count)
    return m.closed
      ? 'The collection closed without any contributors.'
      : 'Each person who contributes will add one strip to the cloth.';
  const explanation = m.wound
    ? `${m.count} people contributed. The loom shows ${m.visible} strips and the rest are rolled up above.`
    : 'Each strip represents one person, whatever they gave.';
  return [
    explanation,
    m.own && 'The coral stripe marks yours.',
    m.closed && 'The stitched edge means the collection is closed.',
  ]
    .filter(Boolean)
    .join(' ');
}

export function Loom(facts: ClothFacts) {
  const m = clothFor(facts);
  return (
    <figure className="k-loom">
      <div className="k-loom-frame" aria-hidden="true">
        {m.form === 'gift' ? (
          <FoldedGift />
        ) : (
          <div
            className="k-loom-weave"
            data-closed={m.closed}
            data-rolled={m.wound > 0}
            style={{ height: `${100 * m.length}%` }}
          >
            {Array.from({ length: m.visible }, (_, i) => (
              <span
                key={i}
                data-pattern={
                  m.own && i === m.visible - 1 ? 'own' : patterns[(m.wound + i) % patterns.length]
                }
              />
            ))}
          </div>
        )}
        <span className="k-loom-tag">Recipient</span>
      </div>
      <figcaption className="k-small k-muted">
        <strong>Many strips, one cloth</strong>
        <br />
        {caption(m)} The gold thread leads to the recipient.
      </figcaption>
    </figure>
  );
}

import { clothFor, type ClothFacts } from '@keo/shared';

// Coral (2) is reserved for the contributor's own confirmation.
const patterns = [1, 10, 3, 4, 7, 5, 12, 11, 9, 13, 8];

function tagName(name: string) {
  if (name.length <= 12) return name;
  const first = name.split(/\s+/)[0];
  return first &&
    first.length <= 12 &&
    !/^(mr|mrs|ms|miss|dr|chief|pastor|alhaji|alhaja)\.?$/i.test(first)
    ? first
    : 'Recipient';
}

function caption(m: ReturnType<typeof clothFor>) {
  if (m.form === 'gift')
    return 'The cloth stays folded after the first payout, even if more money arrives.';
  if (!m.count)
    return m.closed
      ? 'The collection closed without any contributors.'
      : 'Each person who contributes will add one strip to the cloth.';
  const explanation = m.wound
    ? `${m.count} people contributed. The loom shows ${m.visible} strips and the rest are rolled up on the left.`
    : 'Each strip represents one person, whatever they gave.';
  return [
    explanation,
    m.own && 'The coral stripe marks yours.',
    m.closed && 'The stitched edge means the collection is closed.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** A loose end marks an acceptance that has not yet become an open collection. */
export function RecipientThread({ recipient }: { recipient: string }) {
  return (
    <div className="k-loom-frame" data-bare="true" aria-hidden="true">
      <div className="k-loom-line k-loom-line--loose">
        <span>{tagName(recipient)}</span>
      </div>
    </div>
  );
}

export function Loom({ recipient = 'Recipient', ...facts }: ClothFacts & { recipient?: string }) {
  const m = clothFor(facts);
  return (
    <figure className="k-loom">
      <div className="k-loom-frame" aria-hidden="true" data-bare={m.form === 'loom' && !m.visible}>
        {m.form === 'gift' ? (
          // Mount a fresh parcel so it never inherits inline weave styles after payout.
          <div key="gift" className="k-loom-gift" />
        ) : (
          m.visible > 0 && (
            <div
              className="k-loom-weave"
              data-closed={m.closed}
              data-rolled={m.wound > 0}
              style={{
                width: `min(${m.length} * (100% - var(--tag-space)), ${m.visible * 104}px)`,
              }}
            >
              {Array.from({ length: m.visible }, (_, i) => {
                const own = m.own && i === m.visible - 1;
                const design = own ? 2 : patterns[(m.wound + i) % patterns.length];
                const folder = own ? 'landing' : 'loom';
                const strip = m.visible > 11 ? `loom/thin-${design}` : `${folder}/strip-${design}`;
                return (
                  <span
                    key={i}
                    data-pattern={own ? 'own' : design}
                    style={{
                      backgroundImage: `url(/${strip}.webp)`,
                      ['--fringe' as string]: `url(/${folder}/fringe-${design}.webp)`,
                    }}
                  />
                );
              })}
            </div>
          )
        )}
        <div className="k-loom-line">
          <span>{tagName(recipient)}</span>
        </div>
      </div>
      <figcaption className="k-small k-muted">
        <strong>Many strips, one cloth</strong> {caption(m)} The gold thread leads to the recipient.
      </figcaption>
    </figure>
  );
}

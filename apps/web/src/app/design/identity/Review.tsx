'use client';
import { useId, useState } from 'react';
import {
  ArrowRight,
  Check,
  Fingerprint,
  Monitor,
  Smartphone,
  ArrowDown,
  LockKeyhole,
  ArrowUpRight,
} from 'lucide-react';
import { KeoLogo, KeoSymbol, KeoAppIcon } from '../../../components/brand/Logo';
import { HeroDemo } from '../../../components/marketing/HomeInteractive';
import { ChatCompare } from '../../../components/marketing/Sections';
import type { HomeData } from '../../../lib/home';
import './type.css';
import './review.css';

const ideas = [
  ['Original', 'A single gift on the edge of a circle.'],
  ['Contributing circle', 'The gift completes an open embrace.'],
  ['Three languages, one gift', 'Three folds come together around one gift.'],
  ['Current D3b', 'An open circle holds one gift beside the name.'],
  ['Spoken gift', 'The gold dot echoes the Ẹ in Ẹ̀bùn.'],
  ['Woven through', 'One gold thread woven through three strands, like strip-loom cloth.'],
  ['Held open', 'The arms of the k open to hold a single gift.'],
] as const;
/** Concept letters by idea index; 3 is the current production mark. */
const letters = ['A', 'B', 'C', 'B1', 'D', 'E', 'F'];
const concepts = [0, 1, 2, 4, 5, 6];
const screens = [
  'Homepage',
  'Dashboard',
  'Collection',
  'Contribution',
  'Invitation',
  'Sign in',
  'Receipt',
];
const palette = [
  ['Forest', '#0E3B2C'],
  ['Leaf', '#17513D'],
  ['Cream', '#F5F1E8'],
  ['Gold', '#E3A53B'],
  ['Ink', '#15211B'],
  ['Stone', '#56635B'],
];
/** Concept E weft: over the first strand, under the second, over the third. */
const WEFT = 'M1.6 9.6C4.4 9.6 6.6 16.6 13 16.6S21.6 9.6 24.4 9.6';
function Mark({
  id,
  size,
  dark = false,
  mono = false,
}: {
  id: number;
  size: number;
  dark?: boolean;
  mono?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  if (id === 3)
    return <KeoSymbol height={size} tone={mono ? 'mono' : dark ? 'on-dark' : 'colour'} />;
  const ink = mono ? 'currentColor' : dark ? '#FFFDF8' : '#0E3B2C';
  const gold = mono ? 'currentColor' : '#E3A53B';
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true" fill={ink}>
      {id === 0 ? (
        <>
          <circle cx="13" cy="13" r="10" fill="none" stroke={ink} strokeWidth="3.4" />
          <circle cx="20.5" cy="7" r="3.6" fill={gold} />
        </>
      ) : id === 1 ? (
        <>
          <path d="M14.7 1.3C8.4.35 2.2 4.7 1.3 11.1C.15 18.1 5.6 24.7 12.8 24.7C19.8 24.7 25.4 18.9 24.6 11.7C21.3 12.1 19.6 13.5 18.4 16.1C16.7 19.5 11.6 20.7 8.2 17.4C4.9 14.1 6.2 8.3 10.7 6.9C13.2 6.1 14.4 4.4 14.7 1.3Z" />
          <circle cx="20.1" cy="5.8" r="4.1" fill={gold} />
        </>
      ) : id === 4 ? (
        <>
          <path
            d="M6 10H20A7 7 0 1 0 17.95 14.95"
            fill="none"
            stroke={ink}
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <circle cx="13" cy="22.8" r="2.7" fill={gold} />
        </>
      ) : id === 5 ? (
        <>
          <defs>
            <mask id={uid + 'w'}>
              <rect width="26" height="26" fill="#fff" />
              <path d={WEFT} fill="none" stroke="#000" strokeWidth="6.4" />
            </mask>
            <mask id={uid + 'g'}>
              <rect width="26" height="26" fill="#fff" />
              <rect x="9.2" y="0" width="7.6" height="26" fill="#000" />
            </mask>
          </defs>
          <g mask={`url(#${uid}w)`}>
            <rect x="3.6" y="1.5" width="4.4" height="23" rx="1.2" />
            <rect x="18" y="1.5" width="4.4" height="23" rx="1.2" />
          </g>
          <rect x="10.8" y="1.5" width="4.4" height="23" rx="1.2" />
          <path
            d={WEFT}
            fill="none"
            stroke={gold}
            strokeWidth="3.4"
            strokeLinecap="round"
            mask={`url(#${uid}g)`}
          />
        </>
      ) : id === 6 ? (
        <>
          <path
            d="M4.6 2.4V23.6M4.8 16.4C9.6 15.6 14.6 10.6 17.6 3.4M9.6 13.9C13.4 15.6 16.6 19.2 18.4 23.6"
            fill="none"
            stroke={ink}
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20.6" cy="13.2" r="3.5" fill={gold} />
        </>
      ) : (
        <>
          {[0, 120, 240].map((angle) => (
            <path
              key={angle}
              transform={`rotate(${angle} 13 13)`}
              d="M2.6 7C5.8 1.3 13.6 -1.1 19.9 3.2C22.1 4.7 23.5 6.9 24.3 9.2C21.6 7.1 18.9 6.9 15.6 7.7C12.4 8.4 8.8 4.7 2.6 7Z"
            />
          ))}
          <circle cx="13" cy="13" r="3.7" fill={gold} />
        </>
      )}
    </svg>
  );
}
function Word({ id, dark = false }: { id: number; dark?: boolean }) {
  return (
    <span className="id-word" aria-label="Keo">
      {id === 3 ? (
        <KeoLogo height={40} tone={dark ? 'on-dark' : 'colour'} />
      ) : id === 4 ? (
        <span>
          k<span className="id-underdot">e</span>o
        </span>
      ) : (
        <>
          <Mark id={id} size={72} dark={dark} />
          keo
        </>
      )}
    </span>
  );
}
function Story() {
  return (
    <section className="id-story">
      <p className="id-kicker">Why Keo? · Say KEH-oh</p>
      <h2>Three languages. One shared idea.</h2>
      <p>Our name brings together three Nigerian words for gift.</p>
      <div>
        {[
          ['Kyauta', 'Hausa'],
          ['Ẹ̀bùn', 'Yorùbá'],
          ['Onyinye', 'Igbo'],
        ].map(([word, lang]) => (
          <div key={lang}>
            <strong>{word}</strong>
            <small>{lang}</small>
          </div>
        ))}
      </div>
      <b>Giving together.</b>
    </section>
  );
}
function Product({
  id,
  screen,
  data,
  change,
}: {
  id: number;
  screen: number;
  data: HomeData;
  change: (n: number) => void;
}) {
  const current = id === 3;
  const [amount, setAmount] = useState('2,000');
  const [review, setReview] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState('');
  const go = (n: number) => {
    setMessage('');
    change(n);
  };
  const cta = (label: string, action: () => void) => (
    <button type="button" className="id-action" onClick={action}>
      {label}
      <ArrowRight size={17} />
    </button>
  );
  const amountText = '₦' + amount;
  const exact = amount === '2,000' ? '1.25' : amount === '5,000' ? '3.125' : '6.25';
  const money = (
    <div className="id-total">
      <small>Collected so far</small>
      <h2>{data.collected.estimates.NGN}</h2>
      <small>Estimated value · {data.collected.exact}</small>
      <progress max={data.expected} value={data.meeting} />
      <p>{data.meeting} people reached the minimum</p>
    </div>
  );
  return (
    <div className={'id-product ' + (current ? 'id-old' : 'id-new')}>
      <div className="id-bar">
        <button onClick={() => go(0)} aria-label="Preview homepage">
          <Word id={id} />
        </button>
        <span>Demo · No real money</span>
        <button onClick={() => go(5)}>Sign in</button>
      </div>
      {screen === 0 ? (
        <>
          <div className="id-hero">
            <div>
              <p className="id-kicker">
                {current ? 'Giving together, made simple.' : 'Giving together.'}
              </p>
              <h2>
                {current ? (
                  <>
                    Collect money together. <em>Keep everyone in the loop.</em>
                  </>
                ) : (
                  <>
                    Collect money from a group chat <em>without chasing anyone.</em>
                  </>
                )}
              </h2>
              <p>
                {current
                  ? "Create a group collection, share one link and see contributions come in. When you're ready, send the money to the person it's meant for."
                  : 'Create one link, track contributions and see who will receive the money. Everyone stays informed, wherever they are.'}
              </p>
              <div className="id-flex">
                {cta('Try the demo', () => go(1))}
                <a href="#id-how">How it works</a>
              </div>
            </div>
            <HeroDemo data={data} />
          </div>
          <section id="id-how">
            <h2>One link for the whole group.</h2>
            <p>
              Dorcas names Nafiu as the recipient. Once he accepts, she shares a link and everyone
              can follow the collection.
            </p>
            <ChatCompare data={data} />
          </section>
          {!current && <Story />}
        </>
      ) : (
        <div className="id-in">
          {screen === 1 && (
            <>
              <small>Organizer · Dorcas</small>
              <h2>Good morning, Dorcas</h2>
              <section>
                <b>{data.title}</b>
                {money}
                {cta('View collection', () => go(2))}
              </section>
            </>
          )}
          {screen === 2 && (
            <>
              <small>Minimum contribution · ₦2,000</small>
              <h2>{data.title}</h2>
              <p>Organized by Dorcas · For Nafiu</p>
              {money}
              <h3>Latest contributions</h3>
              {data.recent.map((r) => (
                <div className="id-line" key={r.id}>
                  <span>{r.name}</span>
                  <b>{r.estimates.NGN}</b>
                </div>
              ))}
              {cta('Make my contribution', () => go(3))}
            </>
          )}
          {screen === 3 && (
            <>
              <small>{data.title} · For Nafiu</small>
              <h2>{review ? 'Check your contribution' : 'How much would you like to give?'}</h2>
              <p>Minimum ₦2,000 · You can give more.</p>
              {!review && (
                <div className="id-flex">
                  {['2,000', '5,000', '10,000'].map((x) => (
                    <button key={x} aria-pressed={x === amount} onClick={() => setAmount(x)}>
                      ₦{x}
                    </button>
                  ))}
                </div>
              )}
              <section>
                <small>Estimated value</small>
                <h2>{amountText}</h2>
                <b>Exact amount · {exact} test USDC</b>
              </section>
              {review ? (
                <div className="id-flex">
                  {cta('Preview receipt', () => go(6))}
                  <button onClick={() => setReview(false)}>Edit amount</button>
                </div>
              ) : (
                cta('Review', () => setReview(true))
              )}
            </>
          )}
          {screen === 4 && (
            <>
              <small>Private invitation · Nafiu</small>
              <h2>Dorcas would like you to receive the gift.</h2>
              <section>
                <h3>{data.title}</h3>
                <p>20 people · Minimum ₦2,000 each</p>
                <p>
                  Only you can receive the money. You can withdraw approval until the collection
                  opens.
                </p>
              </section>
              {accepted ? (
                <p role="status">Demo accepted. No invitation has been sent.</p>
              ) : (
                cta('Accept in preview', () => setAccepted(true))
              )}
            </>
          )}
          {screen === 5 && (
            <>
              <Fingerprint size={50} />
              <h2>Welcome back</h2>
              <p>
                Use your fingerprint, face or device unlock to sign in. Keo never receives your
                biometric data.
              </p>
              {cta('Continue with a passkey', () =>
                setMessage('Design preview only. No passkey was requested.'),
              )}
              <small>
                <LockKeyhole size={14} /> Signing in never authorizes a payment.
              </small>
              <p role="status">{message}</p>
            </>
          )}
          {screen === 6 && (
            <section className="id-receipt">
              <Word id={id} />
              <small>Sample contribution receipt</small>
              <h2>{amountText}</h2>
              <b>{exact} test USDC</b>
              {[
                ['Collection', data.title],
                ['Recipient', 'Nafiu'],
                ['Credited to', 'Dorcas · Member 1'],
              ].map(([k, v]) => (
                <div className="id-line" key={k}>
                  <span>{k}</span>
                  <b>{v}</b>
                </div>
              ))}
              <small>Illustration only. No transfer took place.</small>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export default function Review({ data }: { data: HomeData }) {
  const [choice, setChoice] = useState(2);
  const [proposed, setProposed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(true);
  const [screen, setScreen] = useState(0);
  const id = proposed ? choice : 3;
  const mode = (
    <div className="id-switch">
      {['Current', 'Proposed'].map((s, i) => (
        <button
          key={s}
          aria-pressed={proposed === Boolean(i)}
          onClick={() => setProposed(Boolean(i))}
        >
          {s}
        </button>
      ))}
    </div>
  );
  return (
    <main className="id-lab">
      <div className="id-nav">
        <div>
          <Word id={id} />
          <span>Identity review</span>
        </div>
        <a href="#id-screens">
          See it in Keo <ArrowDown size={16} />
        </a>
      </div>
      <div className="id-intro">
        <h1>
          Giving together<span>.</span>
        </h1>
        {mode}
      </div>
      <div className="id-grid">
        <section className="id-stage" data-dark={dark} aria-label="Selected logo">
          <svg
            className="id-art"
            viewBox="0 0 740 400"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
          >
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
              <g key={i}>
                <ellipse
                  cx="18"
                  cy="-104"
                  rx={150 + i * 15}
                  ry={165 + i * 10}
                  transform="rotate(-30 18 -104)"
                />
                <ellipse
                  cx="730"
                  cy="532"
                  rx={120 + i * 16}
                  ry={210 + i * 8}
                  transform="rotate(49 730 532)"
                />
              </g>
            ))}
          </svg>
          <div className="id-stage-top">
            <span aria-live="polite">
              {letters[id]} &nbsp; / &nbsp; {ideas[id]?.[0]}
            </span>
            <div>
              {['Cream', 'Forest'].map((s, i) => (
                <button
                  key={s}
                  aria-label={s + ' background'}
                  title={s}
                  aria-pressed={dark === Boolean(i)}
                  onClick={() => setDark(Boolean(i))}
                />
              ))}
            </div>
          </div>
          <Word id={id} dark={dark} />
          <span className="id-stage-foot">Keo &nbsp; / &nbsp; KEH-oh</span>
        </section>
        <div className="id-options" aria-label="Logo directions">
          {concepts.map((n) => {
            const [title, sub] = ideas[n] ?? ['', ''];
            return (
              <button
                key={title}
                aria-pressed={id === n}
                onClick={() => {
                  setChoice(n);
                  setProposed(true);
                }}
              >
                <Mark id={n} size={48} />
                <span>
                  <strong>
                    {letters[n]} &nbsp; {title}
                  </strong>
                  <small>{sub}</small>
                </span>
                <i>{id === n && <Check size={15} />}</i>
              </button>
            );
          })}
        </div>
      </div>
      <div className="id-spec">
        <section>
          <small>At actual size</small>
          <div className="id-scale">
            {[16, 24, 32, 48, 96].map((size) => (
              <div key={size}>
                <Mark size={size} id={id} />
                <span>{size}px</span>
              </div>
            ))}
          </div>
        </section>
        <section>
          <small>Single colour</small>
          <div className="id-tiles">
            <div>
              <Mark id={id} size={54} mono />
            </div>
            <div>
              <Mark id={id} size={54} mono />
            </div>
          </div>
        </section>
        <section>
          <small>App icon &amp; browser tab</small>
          <div className="id-tiles">
            {id === 3 ? (
              <KeoAppIcon height={68} />
            ) : (
              <div className="id-app">
                <Mark id={id} dark size={48} />
              </div>
            )}
            <span>
              <Mark size={16} id={id} /> Keo <ArrowUpRight size={14} />
            </span>
          </div>
        </section>
      </div>
      <div className="id-palette">
        {palette.map(([name, color]) => (
          <div key={name}>
            <i style={{ background: color }} />
            {name}
            <small>{color}</small>
          </div>
        ))}
      </div>
      <section id="id-screens">
        <div className="id-intro">
          <h2>In the product</h2>
          {mode}
        </div>
        <div className="id-tools">
          <div>
            {screens.map((s, n) => (
              <button key={s} onClick={() => setScreen(n)} aria-pressed={screen === n}>
                {s}
              </button>
            ))}
          </div>
          <div className="id-switch">
            <button
              aria-label="Desktop preview"
              aria-pressed={!mobile}
              onClick={() => setMobile(false)}
            >
              <Monitor size={18} />
            </button>
            <button
              aria-label="Mobile preview"
              aria-pressed={mobile}
              onClick={() => setMobile(true)}
            >
              <Smartphone size={18} />
            </button>
          </div>
        </div>
        <div className={'id-window' + (mobile ? ' id-mobile' : '')}>
          <Product id={id} screen={screen} data={data} change={setScreen} />
        </div>
      </section>
      <footer>
        Proposed domain · givewithkeo.com <span>Design preview only · No real transactions</span>
      </footer>
    </main>
  );
}

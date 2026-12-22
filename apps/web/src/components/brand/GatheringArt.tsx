// Original illustration for Keo's welcome moments: a small gathering under a striped canopy, with
// bunting, palms and a low sun. Drawn in JSX from simple shapes; no external artwork is used.
// Decorative by default. Pass `title` only when the picture carries information of its own.

type Person = {
  x: number;
  h: number;
  skin: string;
  gele: string;
  top: string;
  raised?: boolean;
};

const PEOPLE: Person[] = [
  { x: 112, h: 96, skin: '#8a5a3b', gele: '#ff7462', top: '#1f5f8b' },
  { x: 166, h: 112, skin: '#6b4226', gele: '#ffbb43', top: '#238461', raised: true },
  { x: 236, h: 108, skin: '#a86c45', gele: '#238461', top: '#ff7462' },
  { x: 290, h: 90, skin: '#5c3a22', gele: '#1f5f8b', top: '#ffbb43', raised: true },
];

const BASE = 206;
const FLAG_COLORS = ['#ff7462', '#ffbb43', '#238461', '#fff1cd'];
const CANOPY_COLORS = ['#ff7462', '#fff1cd'];

/** Bunting flags hung along a quadratic string from (0, 18) to (400, 18), sagging to y 50. */
function bunting(count: number) {
  const flags: { x: number; y: number; color: string }[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    const x = 400 * t;
    const y = (1 - t) * (1 - t) * 18 + 2 * t * (1 - t) * 50 + t * t * 18;
    flags.push({ x, y, color: FLAG_COLORS[i % FLAG_COLORS.length]! });
  }
  return flags;
}

function frond(x: number, y: number, angle: number, len: number) {
  const ex = x + Math.cos(angle) * len;
  const ey = y + Math.sin(angle) * len + len * 0.45;
  const mx = (x + ex) / 2;
  const my = (y + ey) / 2 - len * 0.18;
  return `M${x} ${y} Q${mx - len * 0.1} ${my} ${ex} ${ey} Q${mx + len * 0.12} ${my + len * 0.08} ${x} ${y}Z`;
}

const FRONDS = [
  [-Math.PI * 0.92, 62],
  [-Math.PI * 0.72, 70],
  [-Math.PI * 0.5, 46],
  [-Math.PI * 0.28, 66],
  [-Math.PI * 0.08, 56],
] as const;

function Palm({
  x,
  base,
  top,
  flip = false,
}: {
  x: number;
  base: number;
  top: number;
  flip?: boolean;
}) {
  return (
    <g transform={flip ? `translate(${2 * x} 0) scale(-1 1)` : undefined}>
      <path
        d={`M${x} ${base} Q${x + 12} ${(base + top) / 2} ${x + 4} ${top}`}
        fill="none"
        stroke="#7a4706"
        strokeWidth="7"
        strokeLinecap="round"
      />
      {FRONDS.map(([a, l], i) => (
        <path key={i} d={frond(x + 4, top, a, l)} fill={i % 2 ? '#10543d' : '#238461'} />
      ))}
    </g>
  );
}

function Figure({ p }: { p: Person }) {
  const bw = p.h * 0.2;
  const shoulderY = BASE - p.h * 0.6;
  const hr = p.h * 0.13;
  const hy = BASE - p.h * 0.8;
  return (
    <g>
      {p.raised && (
        <g stroke={p.top} strokeWidth={bw * 0.42} strokeLinecap="round" fill="none">
          <path d={`M${p.x + bw - 2} ${shoulderY + 10} L${p.x + bw + 12} ${shoulderY - 18}`} />
          <circle
            cx={p.x + bw + 13}
            cy={shoulderY - 21}
            r={bw * 0.24}
            fill={p.skin}
            stroke="none"
          />
        </g>
      )}
      <path
        d={`M${p.x - bw} ${BASE} V${shoulderY + 8} Q${p.x - bw} ${shoulderY} ${p.x - bw + 8} ${shoulderY} H${p.x + bw - 8} Q${p.x + bw} ${shoulderY} ${p.x + bw} ${shoulderY + 8} V${BASE} Z`}
        fill={p.top}
      />
      <circle cx={p.x} cy={hy} r={hr} fill={p.skin} />
      {/* Gele: a wrapped head tie with a fanned tail, the signature of many Nigerian celebrations. */}
      <path
        d={`M${p.x - hr * 1.15} ${hy - hr * 0.1} Q${p.x - hr * 0.6} ${hy - hr * 1.9} ${p.x + hr * 0.2} ${hy - hr * 1.35} Q${p.x + hr * 1.5} ${hy - hr * 1.2} ${p.x + hr * 1.15} ${hy - hr * 0.1} Q${p.x} ${hy - hr * 0.8} ${p.x - hr * 1.15} ${hy - hr * 0.1}Z`}
        fill={p.gele}
      />
      <path
        d={`M${p.x + hr * 1.1} ${hy - hr * 0.6} Q${p.x + hr * 2.6} ${hy - hr * 1.3} ${p.x + hr * 2.4} ${hy + hr * 0.5} Q${p.x + hr * 1.8} ${hy - hr * 0.1} ${p.x + hr * 1.1} ${hy - hr * 0.6}Z`}
        fill={p.gele}
      />
    </g>
  );
}

function Sparkle({ x, y, s, fill }: { x: number; y: number; s: number; fill: string }) {
  return (
    <path
      fill={fill}
      d={`M${x} ${y - s} Q${x} ${y} ${x + s} ${y} Q${x} ${y} ${x} ${y + s} Q${x} ${y} ${x - s} ${y} Q${x} ${y} ${x} ${y - s}Z`}
    />
  );
}

export function GatheringArt({
  title,
  className,
}: {
  /** Set only when the image conveys meaning that the text does not. */
  title?: string;
  className?: string;
}) {
  const labelled = Boolean(title);
  return (
    <svg
      className={className}
      viewBox="0 0 400 240"
      width="100%"
      height="auto"
      role={labelled ? 'img' : undefined}
      aria-hidden={labelled ? undefined : true}
      focusable="false"
    >
      {labelled && <title>{title}</title>}
      {/* Sky disc and hills */}
      <circle cx="330" cy="112" r="34" fill="#ffbb43" />
      <circle cx="330" cy="112" r="22" fill="#fff1cd" />
      <path fill="#96d9ac" d="M0 168Q100 128 200 164T400 146V240H0Z" />
      <path fill="#238461" d="M0 190Q120 164 220 190T400 178V240H0Z" />

      <Palm x={34} base={BASE + 10} top={96} />
      <Palm x={372} base={BASE + 10} top={92} flip />

      {/* Bunting between the palms */}
      <path d="M0 18Q200 50 400 18" fill="none" stroke="#10543d" strokeWidth="2" />
      {bunting(9).map((f, i) => (
        <path
          key={i}
          fill={f.color}
          d={`M${f.x - 7} ${f.y} L${f.x + 7} ${f.y} L${f.x} ${f.y + 15}Z`}
        />
      ))}

      {/* Striped canopy with scalloped hem */}
      <g stroke="#10543d" strokeWidth="3" strokeLinejoin="round">
        <path d="M58 52V176M342 52V176" fill="none" />
      </g>
      {Array.from({ length: 8 }, (_, i) => {
        const x = 62 + i * 34.5;
        const c = CANOPY_COLORS[i % 2];
        return (
          <g key={i}>
            <rect x={x} y="50" width="34.5" height="28" fill={c} />
            <path d={`M${x} 78A17.25 10 0 0 0 ${x + 34.5} 78Z`} fill={c} />
          </g>
        );
      })}

      {PEOPLE.map((p) => (
        <Figure key={p.x} p={p} />
      ))}

      {/* Shared table with a pot of food */}
      <rect x="194" y="182" width="12" height="26" fill="#8a5a0b" />
      <ellipse cx="200" cy="180" rx="84" ry="9" fill="#a46a21" />
      <path
        d="M176 176Q178 148 200 148Q222 148 224 176Z"
        fill="#ff7462"
        stroke="#10543d"
        strokeWidth="2"
      />
      <rect x="170" y="174" width="60" height="5" rx="2" fill="#10543d" />
      <path
        d="M186 150q-4-6 0-12M200 149q-4-6 0-12M214 150q-4-6 0-12"
        fill="none"
        stroke="#fff1cd"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Ground and celebration accents */}
      <path d="M0 216H400V240H0Z" fill="#10543d" />
      <Sparkle x={86} y={128} s={7} fill="#fff1cd" />
      <Sparkle x={248} y={120} s={5} fill="#ffbb43" />
      <Sparkle x={188} y={96} s={4} fill="#fff1cd" />
      <circle cx="140" cy="140" r="3" fill="#ff7462" />
      <circle cx="268" cy="150" r="3" fill="#fff1cd" />
      <circle cx="62" cy="184" r="3" fill="#ffbb43" />
    </svg>
  );
}

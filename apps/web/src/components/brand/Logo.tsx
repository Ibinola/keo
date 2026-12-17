// Keo brand marks: approved direction B1 "Refined circle" (Prompt 13B, D43). Geometry here is the
// single source for the SVG files in public/brand/ and src/app/icon.svg; regenerate them with
// `npm run brand:svgs` (apps/web) after any change. test/components.test.tsx checks they match.
//
// Concept: lowercase "keo" whose o is one circle completed by three contributions of different
// sizes, separated by equal gaps. The circle alone is the symbol, app icon and favicon. It is a
// brand mark, never a spinner or a progress indicator.
import type { SVGProps } from 'react';

export type LogoTone = 'colour' | 'on-dark' | 'mono';
type Part = 'ink' | 'mid' | 'accent';

const FOREST = '#103D30';

export const BRAND_COLOURS: Record<LogoTone, Record<Part, string>> = {
  colour: { ink: FOREST, mid: '#187858', accent: '#E9A83C' },
  'on-dark': { ink: '#FAF8F3', mid: '#5FBF98', accent: '#E9A83C' },
  mono: { ink: 'currentColor', mid: 'currentColor', accent: 'currentColor' },
};

const f = (n: number) => Number(n.toFixed(2));

/** Point on a circle; 0 degrees is twelve o'clock, clockwise. */
function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [f(cx + r * Math.cos(a)), f(cy + r * Math.sin(a))];
}

function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const [x0, y0] = polar(cx, cy, r, from);
  const [x1, y1] = polar(cx, cy, r, to);
  return `M${x0} ${y0}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

/** Three contributions: amber (smallest), emerald, forest. Equal 10 degree gaps. */
const SEGMENTS: readonly [number, number, Part][] = [
  [4, 66, 'accent'],
  [76, 196, 'mid'],
  [206, 354, 'ink'],
];
/** Favicon cut: same order and proportions, wider 16 degree gaps so they survive at 16 px. */
const FAVICON_SEGMENTS: readonly [number, number, Part][] = [
  [6, 64, 'accent'],
  [80, 194, 'mid'],
  [210, 350, 'ink'],
];

const ring = (segs: typeof SEGMENTS, cx: number, cy: number, r: number) =>
  segs.map(([a, b, part]) => ({ d: arc(cx, cy, r, a, b), part }));

/** Wordmark (viewBox 92 x 40): k and e as round-capped strokes (width 7), the o as the circle. */
export const WORDMARK = {
  box: [92, 40] as const,
  stroke: 7,
  letters: 'M3.5 3.5V36.5M20 15.5 8 27M12.5 23.5 20 36.5M34.5 26H55.5A10.5 10.5 0 1 0 53.04 32.75',
  ring: ring(SEGMENTS, 78, 26, 10.5),
};

/** Standalone symbol (viewBox 48 x 48), stroke 10. */
export const SYMBOL = { stroke: 10, ring: ring(SEGMENTS, 24, 24, 15.5) };

/** App icon and favicon (viewBox 48 x 48): ivory circle on a forest tile. */
export const APP_ICON = { stroke: 7.5, ring: ring(SEGMENTS, 24, 24, 12) };
export const FAVICON = { stroke: 9, ring: ring(FAVICON_SEGMENTS, 24, 24, 12.5) };

function Ring({
  parts,
  stroke,
  tone,
}: {
  parts: typeof SYMBOL.ring;
  stroke: number;
  tone: LogoTone;
}) {
  const c = BRAND_COLOURS[tone];
  return (
    <g fill="none" strokeWidth={stroke}>
      {parts.map((p) => (
        <path key={p.d} d={p.d} stroke={c[p.part]} />
      ))}
    </g>
  );
}

type MarkProps = Omit<SVGProps<SVGSVGElement>, 'children' | 'viewBox'> & {
  tone?: LogoTone;
  /** Accessible name. Pass null when a visible text label already names the link or control. */
  title?: string | null;
};

function a11y(title: string | null) {
  return title === null
    ? ({ 'aria-hidden': true, focusable: false } as const)
    : ({ role: 'img', 'aria-label': title } as const);
}

/** Primary identity: the "keo" wordmark. Minimum 64 px wide (16 px tall). */
export function KeoLogo({ tone = 'colour', title = 'Keo', height = 32, ...rest }: MarkProps) {
  const h = Number(height);
  const [w, bh] = WORDMARK.box;
  return (
    <svg viewBox={`0 0 ${w} ${bh}`} height={h} width={f((h * w) / bh)} {...a11y(title)} {...rest}>
      <path
        d={WORDMARK.letters}
        fill="none"
        stroke={BRAND_COLOURS[tone].ink}
        strokeWidth={WORDMARK.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Ring parts={WORDMARK.ring} stroke={WORDMARK.stroke} tone={tone} />
    </svg>
  );
}

/** Standalone circle. Minimum 20 px; below that use the favicon cut (KeoAppIcon small). */
export function KeoSymbol({ tone = 'colour', title = 'Keo', height = 32, ...rest }: MarkProps) {
  return (
    <svg viewBox="0 0 48 48" height={height} width={height} {...a11y(title)} {...rest}>
      <Ring parts={SYMBOL.ring} stroke={SYMBOL.stroke} tone={tone} />
    </svg>
  );
}

/**
 * App icon: ivory circle on a forest tile. At 24 px and below it switches to the favicon cut,
 * whose wider gaps stay visible at 16 px.
 */
export function KeoAppIcon({ title = 'Keo', height = 48, ...rest }: Omit<MarkProps, 'tone'>) {
  const small = Number(height) <= 24;
  const g = small ? FAVICON : APP_ICON;
  return (
    <svg viewBox="0 0 48 48" height={height} width={height} {...a11y(title)} {...rest}>
      <rect width={48} height={48} rx={11} fill={FOREST} />
      <Ring parts={g.ring} stroke={g.stroke} tone="on-dark" />
    </svg>
  );
}

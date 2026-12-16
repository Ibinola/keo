// Keo brand marks. Geometry is the single source for the SVG files in public/brand/ (keep in sync;
// test/brand.test.tsx compares them). Concept "Meeting point": a steady stem (the agreed
// recipient) and two contribution strokes converging on one amber point: many contributions,
// one destination.
import type { SVGProps } from 'react';

export type LogoTone = 'colour' | 'on-dark' | 'mono';

const TONES: Record<LogoTone, { stem: string; arm: string; dot: string; word: string }> = {
  colour: { stem: '#103D30', arm: '#187858', dot: '#E9A83C', word: '#172A24' },
  'on-dark': { stem: '#FAF8F3', arm: '#5FBF98', dot: '#E9A83C', word: '#FAF8F3' },
  mono: { stem: 'currentColor', arm: 'currentColor', dot: 'currentColor', word: 'currentColor' },
};

export const SYMBOL_PATHS = {
  stem: { x: 7.5, y: 6, width: 8, height: 36, rx: 4 },
  arms: 'M37.5 8.5 29.5 16.5M37.5 39.5 29.5 31.5',
  dot: { cx: 22, cy: 24, r: 4.5 },
} as const;

export const WORDMARK_PATHS = {
  k: 'M5 3V29M18 13 10.5 21 18 29',
  e: 'M27.5 21H42.5A7.5 7.5 0 1 0 40.3 26.3',
  o: { cx: 59.5, cy: 21, r: 7.5 },
} as const;

function SymbolShapes({ tone }: { tone: LogoTone }) {
  const c = TONES[tone];
  return (
    <>
      <rect {...SYMBOL_PATHS.stem} fill={c.stem} />
      <path
        d={SYMBOL_PATHS.arms}
        stroke={c.arm}
        strokeWidth={8}
        strokeLinecap="round"
        fill="none"
      />
      <circle {...SYMBOL_PATHS.dot} fill={c.dot} />
    </>
  );
}

function WordShapes({ colour }: { colour: string }) {
  return (
    <g fill="none" stroke={colour} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round">
      <path d={WORDMARK_PATHS.k} />
      <path d={WORDMARK_PATHS.e} />
      <circle {...WORDMARK_PATHS.o} />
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

/** Standalone symbol. Minimum size 16 px. */
export function KeoSymbol({ tone = 'colour', title = 'Keo', height = 32, ...rest }: MarkProps) {
  return (
    <svg viewBox="0 0 48 48" height={height} width={height} {...a11y(title)} {...rest}>
      <SymbolShapes tone={tone} />
    </svg>
  );
}

/** Horizontal logo: symbol plus wordmark. Minimum width 72 px. */
export function KeoLogo({ tone = 'colour', title = 'Keo', height = 32, ...rest }: MarkProps) {
  const h = Number(height);
  return (
    <svg viewBox="0 0 128 48" height={h} width={(h * 128) / 48} {...a11y(title)} {...rest}>
      <SymbolShapes tone={tone} />
      <g transform="translate(56 8)">
        <WordShapes colour={TONES[tone].word} />
      </g>
    </svg>
  );
}

/** Wordmark alone, for places where the symbol already appears nearby. */
export function KeoWordmark({ tone = 'colour', title = 'Keo', height = 24, ...rest }: MarkProps) {
  const h = Number(height);
  return (
    <svg viewBox="0 0 72 32" height={h} width={(h * 72) / 32} {...a11y(title)} {...rest}>
      <WordShapes colour={TONES[tone].word} />
    </svg>
  );
}

/** App icon: the on-dark symbol on a forest tile (favicon, home-screen icon). */
export function KeoAppIcon({ title = 'Keo', height = 48, ...rest }: Omit<MarkProps, 'tone'>) {
  return (
    <svg viewBox="0 0 48 48" height={height} width={height} {...a11y(title)} {...rest}>
      <rect width={48} height={48} rx={11} fill="#103D30" />
      <g transform="translate(4.8 4.8) scale(.8)">
        <SymbolShapes tone="on-dark" />
      </g>
    </svg>
  );
}

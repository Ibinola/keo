// D3b. Regenerate all standalone SVGs with npm run brand:svgs in apps/web.
import type { SVGProps } from 'react';
export type LogoTone = 'colour' | 'on-dark' | 'mono';
const FOREST = '#0E3B2C';
const ink = { colour: FOREST, 'on-dark': '#FFFDF8', mono: 'currentColor' };

// Original B. One continuous arc, with one gift at its opening.
export const SYMBOL =
  'M14.7 1.3C8.4.35 2.2 4.7 1.3 11.1C.15 18.1 5.6 24.7 12.8 24.7C19.8 24.7 25.4 18.9 24.6 11.7C21.3 12.1 19.6 13.5 18.4 16.1C16.7 19.5 11.6 20.7 8.2 17.4C4.9 14.1 6.2 8.3 10.7 6.9C13.2 6.1 14.4 4.4 14.7 1.3Z';
// Bricolage Grotesque 800 (OFL), outlined at 100 units/em, tracking -0.055em.
// The circle occupies 0.86em and is separated from the letters by 0.22em.
export const WORDMARK = {
  width: 275,
  height: 86,
  letters:
    'M114.2 78.35V6.25H130V46.05Q132.9 43.95 135.45 41.55Q138 39.15 140.15 36.55Q142.3 33.95 144.05 31.2Q145.8 28.45 147.1 25.55H165.5Q164.2 29.45 161.9 33.3Q159.6 37.15 156.3 40.4Q153 43.65 148.45 45.95Q143.9 48.25 138.2 49.05V50.85Q145.4 49.45 150.05 50.8Q154.7 52.15 157.5 55.15Q160.3 58.15 161.8 62.15Q163.3 66.15 164.3 70.05L166.4 78.35H148.9L147.9 73.35Q146.9 68.45 145.55 64.95Q144.2 61.45 141.7 59.5Q139.2 57.55 134.5 57.55H130V78.35ZM194.3 79.75Q187.7 79.75 182.5 78Q177.3 76.25 173.65 72.85Q170 69.45 168.1 64.45Q166.2 59.45 166.2 52.95Q166.2 46.65 168.05 41.35Q169.9 36.05 173.35 32.2Q176.8 28.35 181.85 26.25Q186.9 24.15 193.2 24.15Q199.6 24.15 204.45 26.2Q209.3 28.25 212.45 32.25Q215.6 36.25 217.1 42Q218.6 47.75 218.1 55.15L176.8 55.45V47.05L208.9 46.75L203.2 50.65Q203.9 45.65 202.6 42.5Q201.3 39.35 198.8 37.9Q196.3 36.45 193.4 36.45Q189.9 36.45 187.25 38.35Q184.6 40.25 183.1 43.85Q181.6 47.45 181.6 52.65Q181.6 60.85 185.15 64.55Q188.7 68.25 194.2 68.25Q196.9 68.25 198.7 67.5Q200.5 66.75 201.65 65.6Q202.8 64.45 203.45 63.05Q204.1 61.65 204.5 60.35L218.5 63.35Q217.7 67.05 215.95 70.05Q214.2 73.05 211.25 75.25Q208.3 77.45 204.15 78.6Q200 79.75 194.3 79.75ZM246.7 79.75Q238.7 79.75 232.55 76.65Q226.4 73.55 222.9 67.35Q219.4 61.15 219.4 51.85Q219.4 42.55 222.9 36.4Q226.4 30.25 232.6 27.2Q238.8 24.15 246.8 24.15Q254.8 24.15 261 27.25Q267.2 30.35 270.7 36.5Q274.2 42.65 274.2 51.95Q274.2 61.45 270.6 67.65Q267 73.85 260.75 76.8Q254.5 79.75 246.7 79.75ZM247.2 68.05Q250.8 68.05 253.2 66.4Q255.6 64.75 256.8 61.35Q258 57.95 258 52.95Q258 47.65 256.7 44Q255.4 40.35 252.85 38.4Q250.3 36.45 246.3 36.45Q242.9 36.45 240.45 38.1Q238 39.75 236.8 43.15Q235.6 46.55 235.6 51.65Q235.6 59.85 238.65 63.95Q241.7 68.05 247.2 68.05Z',
};

function Gift({ tone }: { tone: LogoTone }) {
  return (
    <>
      <path d={SYMBOL} fill={ink[tone]} />
      <circle cx="20.1" cy="5.8" r="4.1" fill={tone === 'mono' ? 'currentColor' : '#E3A53B'} />
    </>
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

export function KeoLogo({ tone = 'colour', title = 'Keo', height = 32, ...rest }: MarkProps) {
  return (
    <svg
      viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`}
      height={height}
      width={Math.round((Number(height) * WORDMARK.width) / WORDMARK.height)}
      {...a11y(title)}
      {...rest}
    >
      <g transform="scale(3.307692)">
        <Gift tone={tone} />
      </g>
      <path d={WORDMARK.letters} fill={ink[tone]} />
    </svg>
  );
}
export function KeoSymbol({ tone = 'colour', title = 'Keo', height = 32, ...rest }: MarkProps) {
  return (
    <svg viewBox="0 0 26 26" height={height} width={height} {...a11y(title)} {...rest}>
      <Gift tone={tone} />
    </svg>
  );
}
export function KeoAppIcon({ title = 'Keo', height = 48, ...rest }: Omit<MarkProps, 'tone'>) {
  const small = Number(height) <= 24;
  return (
    <svg viewBox="0 0 32 32" height={height} width={height} {...a11y(title)} {...rest}>
      <rect width="32" height="32" rx="7" fill={FOREST} />
      <g transform={small ? 'translate(3 3)' : 'translate(5 5) scale(0.846154)'}>
        <Gift tone="on-dark" />
      </g>
    </svg>
  );
}

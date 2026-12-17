// Writes the brand SVG files from the geometry in src/components/brand/Logo.tsx.
// Run from apps/web: npm run brand:svgs. Output is committed; a test checks it stays in step.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KeoAppIcon, KeoLogo, KeoSymbol } from '../src/components/brand/Logo';

const root = join(import.meta.dirname, '..');

/** Standalone file: xmlns, a <title> for assistive technology, no fixed pixel size. */
function file(el: ReactElement): string {
  return (
    renderToStaticMarkup(el)
      .replace(/^<svg[^>]*>/, (tag) => tag.replace(/ (height|width)="[^"]*"/g, ''))
      .replace(' role="img" aria-label="Keo"', ' role="img" aria-labelledby="t"')
      .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
      .replace(/(<svg[^>]*>)/, '$1<title id="t">Keo</title>') + '\n'
  );
}

const files: Record<string, ReactElement> = {
  'public/brand/keo-logo.svg': <KeoLogo />,
  'public/brand/keo-logo-on-dark.svg': <KeoLogo tone="on-dark" />,
  'public/brand/keo-logo-mono.svg': <KeoLogo tone="mono" color="#000" />,
  'public/brand/keo-symbol.svg': <KeoSymbol />,
  'public/brand/keo-symbol-on-dark.svg': <KeoSymbol tone="on-dark" />,
  'public/brand/keo-symbol-mono.svg': <KeoSymbol tone="mono" color="#000" />,
  'public/brand/keo-symbol-mono-white.svg': <KeoSymbol tone="mono" color="#fff" />,
  'public/brand/keo-app-icon.svg': <KeoAppIcon />,
  'src/app/icon.svg': <KeoAppIcon height={16} />,
};

for (const [path, el] of Object.entries(files)) writeFileSync(join(root, path), file(el));
console.log(`wrote ${Object.keys(files).length} brand SVG files`);

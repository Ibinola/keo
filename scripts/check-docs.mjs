// Foundation check: internal Markdown links resolve, and requirement/experiment IDs are present.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const files = [
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
  ...readdirSync(join(root, 'docs'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => `docs/${f}`),
];
const errors = [];

for (const f of files) {
  const text = readFileSync(join(root, f), 'utf8');
  for (const m of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = m[1].split('#')[0];
    if (!target || /^(https?:|mailto:)/.test(target)) continue;
    if (!existsSync(resolve(root, dirname(f), target))) errors.push(`${f}: broken link ${m[1]}`);
  }
}

const need = (file, ids) => {
  const text = readFileSync(join(root, file), 'utf8');
  for (const id of ids)
    if (!new RegExp(`\\b${id}\\b`).test(text)) errors.push(`${file}: missing ${id}`);
};
const range = (p, a, b, w = 2) =>
  Array.from({ length: b - a + 1 }, (_, i) => p + String(a + i).padStart(w, '0'));
need('docs/requirements.md', [...range('O', 1, 7, 1), ...range('K', 1, 33)]);
need('docs/experiments.md', range('E', 1, 9, 1));

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`docs ok: ${files.length} files, links and IDs verified`);

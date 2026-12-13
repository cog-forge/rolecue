// Design-token adoption audit (R0 baseline, R9 after). Heuristic counts, not proof: use them as a before/after metric.
// Usage: node pipelines/ui-redesign/scripts/token-audit.mjs --label before --run 2026-12-14-r1
// Writes work/<run>/token-audit-<label>.json and .md. Reads frontend/src only. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pipeRoot = path.resolve(here, '..');
const src = path.resolve(pipeRoot, '../../frontend/src');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const label = arg('label', 'before');
const run = arg('run', new Date().toISOString().slice(0, 10) + '-r1');
const outDir = path.join(pipeRoot, 'work', run);
fs.mkdirSync(outDir, { recursive: true });

const palette = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
const util = '(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide|decoration|shadow)';
const semantic = '(?:background|foreground|primary|secondary|muted|accent|destructive|card|popover|border|input|ring|success|warning|info|brand|sidebar|chart)';
const metrics = {
  'token-colour': new RegExp(`\\b${util}-${semantic}(?:-[\\w-]+)?(?:\\/\\d+)?\\b`, 'g'),
  'palette-colour': new RegExp(`\\b${util}-${palette}-(?:50|[1-9]00|950)(?:\\/\\d+)?\\b`, 'g'),
  'raw-hex-class': /\b(?:bg|text|border|ring|fill|stroke|from|via|to)-\[#[0-9a-fA-F]{3,8}\]/g,
  'hex-literal': /['"`]#[0-9a-fA-F]{3,8}['"`]/g,
  'arbitrary-px': /\b[a-z-]+-\[\d+(?:\.\d+)?px\]/g,
  'arbitrary-other': /\b(?:w|h|min-w|min-h|max-w|max-h|p|px|py|m|mx|my|gap|text|rounded|top|left|right|bottom)-\[(?!\d+(?:\.\d+)?px\])[^\]]+\]/g,
  'transition-all': /\btransition-all\b/g,
  'inline-style': /\bstyle=\{\{/g,
};

function walk(p) {
  return fs.readdirSync(p, { withFileTypes: true }).flatMap((e) => {
    const f = path.join(p, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === '.next' ? [] : walk(f);
    return /\.(tsx|css)$/.test(e.name) && !/\.test\.|\.stories\./.test(e.name) ? [f] : [];
  });
}

// Area = first folder under src that matters (features/<x>, components/<x>, app/<group>).
function area(file) {
  const rel = path.relative(src, file).split(path.sep);
  if (rel[0] === 'features') return `features/${rel[1]}${rel[2] && !/\./.test(rel[2]) ? '/' + rel[2] : ''}`;
  if (rel[0] === 'components') return `components/${rel[1] && !/\./.test(rel[1]) ? rel[1] : '(root)'}`;
  if (rel[0] === 'app') return `app/${rel[1] && !/\./.test(rel[1]) ? rel[1] : '(root)'}`;
  return rel[0];
}

const totals = {}; const byArea = {};
for (const f of walk(src)) {
  if (path.basename(f) === 'globals.css') continue; // the token definitions themselves
  const text = fs.readFileSync(f, 'utf8');
  const a = area(f);
  byArea[a] ??= {};
  for (const [k, re] of Object.entries(metrics)) {
    const n = (text.match(re) ?? []).length;
    if (!n) continue;
    totals[k] = (totals[k] ?? 0) + n;
    byArea[a][k] = (byArea[a][k] ?? 0) + n;
  }
}

const adoption = (m) => {
  const t = m['token-colour'] ?? 0;
  const bad = (m['palette-colour'] ?? 0) + (m['raw-hex-class'] ?? 0) + (m['hex-literal'] ?? 0);
  return t + bad ? Math.round((1000 * t) / (t + bad)) / 10 : null;
};
const rows = Object.entries(byArea).map(([a, m]) => ({ area: a, adoption: adoption(m), ...m }))
  .filter((r) => Object.keys(r).length > 2).sort((x, y) => (x.adoption ?? 101) - (y.adoption ?? 101));
const report = { label, run, generated: new Date().toISOString(), totals: { ...totals, colourTokenAdoptionPct: adoption(totals) }, areas: rows };
fs.writeFileSync(path.join(outDir, `token-audit-${label}.json`), JSON.stringify(report, null, 2));

const cols = Object.keys(metrics);
const md = [
  `# Token audit (${label}, run ${run})`, '',
  'Colour token adoption = semantic token classes / (semantic + palette + raw hex). Heuristic regex count; palette classes are legitimate for status chips, so read the trend, not the absolute number.', '',
  `**Total colour token adoption: ${report.totals.colourTokenAdoptionPct ?? 'n/a'} %**`, '',
  `| Metric | Count |`, `|---|---|`, ...cols.map((c) => `| ${c} | ${totals[c] ?? 0} |`), '',
  `## Worst areas first`, '',
  `| Area | Adoption % | ${cols.join(' | ')} |`, `|---|---|${cols.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.area} | ${r.adoption ?? '-'} | ${cols.map((c) => r[c] ?? 0).join(' | ')} |`),
].join('\n');
fs.writeFileSync(path.join(outDir, `token-audit-${label}.md`), md + '\n');
console.log(md.split('\n').slice(0, 16).join('\n'));
console.log(`\nwritten to work/${run}/token-audit-${label}.{json,md}`);

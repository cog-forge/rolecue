// Mechanical UI gate for touched files (P7 Gate A). Heuristic: findings are a to-do list, not proof.
// Usage: node pipelines/ui-refactor/scripts/gate.mjs [path ...]   (no args: files changed vs HEAD under frontend/src)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const exts = new Set(['.tsx', '.ts', '.css']);

function walk(p) {
  const st = fs.statSync(p);
  if (st.isFile()) return [p];
  return fs.readdirSync(p).flatMap((n) => (n === 'node_modules' || n === '.next' ? [] : walk(path.join(p, n))));
}

let files;
const args = process.argv.slice(2);
if (args.length) {
  files = args.flatMap((a) => walk(path.resolve(repo, a)));
} else {
  const out = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', 'frontend/src'], { encoding: 'utf8' });
  files = out.split('\n').filter(Boolean).map((l) => path.resolve(repo, l.slice(3).trim().replace(/"/g, ''))).filter((f) => fs.existsSync(f)).flatMap(walk);
}
files = files.filter((f) => exts.has(path.extname(f)) && !/[\\/](tests?|__tests__)[\\/]|\.test\./.test(f));

const palette = '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
const rules = [
  { id: 'raw-hex', sev: 'S2', re: /(?:className|class)=.*#[0-9a-fA-F]{3,8}\b|(?:bg|text|border|ring|fill|stroke)-\[#[0-9a-fA-F]{3,8}\]/, msg: 'raw hex in className; use tokens (UI-RULES §8)', only: 'tsx' },
  { id: 'brand-palette', sev: 'S3', re: new RegExp(`(?:bg|text|border|ring)-${palette}-(?:[1-9]00|950)\\b`), msg: 'Tailwind palette colour; fine for semantic status chips, not for brand/accent (UI-RULES §8)', only: 'tsx' },
  { id: 'transition-all', sev: 'S3', re: /\btransition-all\b/, msg: 'transition-all animates layout props; list transform/opacity/colors', only: 'tsx' },
  { id: 'outline-none', sev: 'S2', re: /(?<![:\w-])outline-none\b|\bfocus-visible:outline-none\b/, unless: /focus-visible:(?:ring|outline-\d|outline-ring|border)|focus:(?:ring|outline-\d)|focus-within:ring/, msg: 'outline-none without a focus-visible replacement', only: 'tsx' },
  { id: 'click-non-interactive', sev: 'S1', re: /<(?:div|span|tr|li|td)\b[^>]*\bonClick=(?![^>]*\brole=)/, msg: 'onClick on non-interactive element without role; use button/link (UI-RULES §2)', only: 'tsx' },
  { id: 'img-alt', sev: 'S2', re: /<img\b(?![^>]*\balt=)/, msg: 'img without alt', only: 'tsx' },
  { id: 'inline-color', sev: 'S3', re: /style=\{\{[^}]*(?:color|background)\s*:\s*['"`]#/, msg: 'inline colour style; allowed only for user-chosen colours', only: 'tsx' },
  { id: 'dialog-fixed-px', sev: 'S3', re: /<Dialog(?:Content)\b[^>]*className=["'{`][^>]*\b(?:h|w)-\[\d+px\]/, msg: 'dialog sized in fixed px; use min(..., 92vw)/dvh (UI-RULES §3, §5)', only: 'tsx' },
  { id: 'emoji-icon', sev: 'S3', re: /[\u{1F300}-\u{1FAFF}]/u, msg: 'emoji in UI source; use lucide-react', only: 'tsx' },
  { id: 'hardcoded-string', sev: 'S3', re: />\s*[A-Z][a-z]{2,}(?:\s+[A-Za-z]{2,}){1,}\s*<\//, msg: 'possible hard-coded visible string; use next-intl keys in en and vi (UI-RULES §9)', only: 'tsx' },
];

// Single-line heuristic: skips `asChild` (label lives on the child Link) and tags whose props continue on the next line.
const iconBtn = /<Button\b(?=[^>]*\bsize=["']icon)(?![^>]*\b(?:aria-label|asChild)\b)[^>]*>/;
let total = 0;
const bySev = { S1: 0, S2: 0, S3: 0 };
for (const f of files) {
  const rel = path.relative(repo, f).replaceAll('\\', '/');
  const isTsx = f.endsWith('.tsx');
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (/gate-ignore/.test(line)) return;
    for (const r of rules) {
      if (r.only === 'tsx' && !isTsx) continue;
      if (r.re.test(line) && !(r.unless && r.unless.test(line))) { console.log(`${rel}:${i + 1}  [${r.sev}] ${r.id}: ${r.msg}`); bySev[r.sev]++; total++; }
    }
    if (isTsx && iconBtn.test(line)) { console.log(`${rel}:${i + 1}  [S1] icon-button-label: icon-only Button without aria-label (UI-RULES §2)`); bySev.S1++; total++; }
  });
}
console.log(`\n${files.length} files scanned, ${total} findings (S1 ${bySev.S1}, S2 ${bySev.S2}, S3 ${bySev.S3}). Add "gate-ignore" in a line comment to skip a verified false positive.`);
process.exitCode = bySev.S1 ? 1 : 0;

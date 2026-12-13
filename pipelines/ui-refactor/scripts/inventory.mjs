// Lists every Next.js page under frontend/src/app and writes work/<run-id>/screens.md.
// Usage: node pipelines/ui-refactor/scripts/inventory.mjs --run 2026-12-13-r1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pipeRoot = path.resolve(here, '..');
const appDir = path.resolve(pipeRoot, '../../frontend/src/app');
const runIdx = process.argv.indexOf('--run');
const run = runIdx > 0 ? process.argv[runIdx + 1] : new Date().toISOString().slice(0, 10) + '-r1';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name === 'page.tsx' ? [p] : [];
  });
}

function toRoute(file) {
  const rel = path.relative(appDir, path.dirname(file)).split(path.sep);
  const segs = rel.filter((s) => s && !/^\(.*\)$/.test(s));
  return '/' + segs.join('/');
}

function portal(file, route) {
  const groups = path.relative(appDir, file).split(path.sep).filter((s) => /^\(.*\)$/.test(s));
  if (route.startsWith('/admin')) return 'Admin';
  if (route.startsWith('/recruiter')) return 'Recruiter';
  if (groups.includes('(auth)')) return 'Auth';
  if (groups.includes('(public)')) return 'Public';
  if (groups.includes('(candidate)')) return 'Candidate';
  if (route.startsWith('/state-preview')) return 'Dev';
  return 'Shared workspace';
}

const persona = { Admin: 'Admin', Recruiter: 'Recruiter', Auth: 'Visitor', Public: 'Visitor', Candidate: 'Candidate', Dev: '-', 'Shared workspace': 'Candidate / Recruiter' };

const rows = walk(appDir)
  .map((f) => ({ route: toRoute(f), portal: portal(f, toRoute(f)), file: path.relative(path.resolve(pipeRoot, '../../frontend'), f).replaceAll('\\', '/') }))
  .sort((a, b) => a.portal.localeCompare(b.portal) || a.route.localeCompare(b.route));

const outDir = path.join(pipeRoot, 'work', run);
fs.mkdirSync(path.join(outDir, 'shots'), { recursive: true });

let md = `# Screens (run ${run})\n\nGenerated ${new Date().toISOString()}. ${rows.length} pages.\nPriority: core / secondary / rare. Status: todo / done / partial / deferred.\n\n`;
for (const portalName of [...new Set(rows.map((r) => r.portal))]) {
  md += `## ${portalName}\n\n| Route | Persona | Priority | Status | Page file |\n|---|---|---|---|---|\n`;
  for (const r of rows.filter((x) => x.portal === portalName)) {
    md += `| \`${r.route}\` | ${persona[portalName]} | | todo | \`${r.file}\` |\n`;
  }
  md += '\n';
}
md += '## Token baseline\n\n(paste the --brand-*, radius, font and shadow variables from frontend/src/app/globals.css)\n';

fs.writeFileSync(path.join(outDir, 'screens.md'), md);
console.log(`Wrote ${path.join(outDir, 'screens.md')} (${rows.length} pages)`);
const counts = rows.reduce((m, r) => ((m[r.portal] = (m[r.portal] || 0) + 1), m), {});
console.log(counts);

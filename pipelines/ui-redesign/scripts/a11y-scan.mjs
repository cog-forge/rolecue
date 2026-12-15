// Automated accessibility scan with axe-core (R0 baseline, R9 gate). Catches roughly 30-50 % of WCAG issues; manual checks are still required (R9).
// Usage (cwd = repo root):
//   npm install --prefix pipelines/ui-redesign @axe-core/playwright     # once; local and git-ignored, does not touch frontend/package.json
//   $env:ROLECUE_EMAIL='...'; $env:ROLECUE_PASSWORD='...'                # a throwaway test user, never real credentials
//   node pipelines/ui-redesign/scripts/a11y-scan.mjs --routes <routes.json> --out pipelines/ui-redesign/work/<run>/a11y-before [--public]
//   env: ROLECUE_URL (default http://localhost:3000)  BROWSER_EXE (optional, a Chromium/Edge path)
// routes file: { "name": "/path", ... } (same format as ui-refactor/scripts/layout-scan.mjs). --public skips login.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const need = (what, hint) => { console.error(`Missing ${what}. ${hint}`); process.exit(2); };

const feReq = createRequire(path.resolve('frontend/package.json'));
const pipeReq = createRequire(path.resolve('pipelines/ui-redesign/package.json'));
let chromium; let AxeBuilder;
try { ({ chromium } = feReq('playwright')); } catch { need('playwright', 'Run `bun install --frozen-lockfile` in frontend/ first.'); }
try { ({ AxeBuilder } = pipeReq('@axe-core/playwright')); } catch { need('@axe-core/playwright', 'Run: npm install --prefix pipelines/ui-redesign @axe-core/playwright'); }

const routesFile = arg('routes'); if (!routesFile) need('--routes', 'Pass a routes JSON file.');
const routes = JSON.parse(fs.readFileSync(routesFile, 'utf8'));
const out = arg('out', 'a11y-scan'); fs.mkdirSync(out, { recursive: true });
const base = process.env.ROLECUE_URL ?? 'http://localhost:3000';
const isPublic = process.argv.includes('--public');
const email = process.env.ROLECUE_EMAIL; const password = process.env.ROLECUE_PASSWORD;
if (!isPublic && (!email || !password)) need('ROLECUE_EMAIL / ROLECUE_PASSWORD', 'Set a throwaway test user, or pass --public for logged-out routes.');

const matrix = [[360, 780, 'w360'], [1280, 800, 'w1280']];
const themes = ['light', 'dark'];
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXE ? { executablePath: process.env.BROWSER_EXE } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
if (!isPublic) {
  await page.goto(`${base}/login`);
  await page.getByLabel(/email/i).first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.keyboard.press('Enter');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
}

const impactRank = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const all = [];
for (const [name, url] of Object.entries(routes)) {
  for (const [w, h, wl] of matrix) for (const theme of themes) {
    await page.setViewportSize({ width: w, height: h });
    await page.emulateMedia({ colorScheme: theme });
    try {
      await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      const res = await new AxeBuilder({ page }).withTags(tags).analyze();
      for (const v of res.violations) all.push({ route: name, url, width: wl, theme, rule: v.id, impact: v.impact ?? 'minor', help: v.help, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') ?? '', wcag: v.tags.filter((t) => /^wcag\d/.test(t)).join(',') });
      console.log(`${name.padEnd(28)} ${wl} ${theme.padEnd(5)} ${res.violations.length} rule(s)`);
    } catch (e) { all.push({ route: name, url, width: wl, theme, rule: 'scan-error', impact: 'serious', help: String(e.message).slice(0, 120), nodes: 0, sample: '', wcag: '' }); console.log(`${name} ${wl} ${theme} ERROR ${e.message}`); }
  }
}
await browser.close();

all.sort((a, b) => impactRank[a.impact] - impactRank[b.impact] || b.nodes - a.nodes);
const count = (i) => all.filter((f) => f.impact === i).length;
fs.writeFileSync(path.join(out, 'findings.json'), JSON.stringify(all, null, 2));
const md = [
  '# Accessibility scan (axe-core)', '',
  `Routes: ${Object.keys(routes).length}. Widths 360/1280, light and dark, reduced motion on. Generated ${new Date().toISOString()}.`, '',
  `**critical ${count('critical')} | serious ${count('serious')} | moderate ${count('moderate')} | minor ${count('minor')}**`, '',
  '| Impact | Route | Width | Theme | Rule | Nodes | WCAG | First node |', '|---|---|---|---|---|---|---|---|',
  ...all.map((f) => `| ${f.impact} | ${f.route} | ${f.width} | ${f.theme} | ${f.rule}: ${f.help} | ${f.nodes} | ${f.wcag} | \`${f.sample.slice(0, 70)}\` |`),
].join('\n');
fs.writeFileSync(path.join(out, 'findings.md'), md + '\n');
console.log(`\ncritical ${count('critical')} serious ${count('serious')} moderate ${count('moderate')} minor ${count('minor')}  ->  ${out}/findings.md`);
process.exit(count('critical') + count('serious') ? 1 : 0);

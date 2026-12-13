// Mechanical layout scan in a real browser (P4b Gate). Heuristic: findings are a to-do list, not proof.
// Usage: node pipelines/ui-refactor/scripts/layout-scan.mjs --routes work/<run>/routes-recruiter.json --out work/<run>/scan
//   env: ROLECUE_URL (default http://localhost:3000) ROLECUE_EMAIL ROLECUE_PASSWORD BROWSER_EXE
// routes file: { "name": "/path", ... }. Needs `playwright` from frontend/node_modules (run with cwd = frontend or NODE_PATH).
// Per route it loads 3 widths x 2 themes, plus an "error" pass (API calls aborted) and a "loading" pass (API calls delayed).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.resolve('frontend/package.json'));
const { chromium } = require('playwright');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const routes = JSON.parse(fs.readFileSync(arg('routes'), 'utf8'));
const out = arg('out', 'scan');
const base = process.env.ROLECUE_URL ?? 'http://localhost:3000';
const apiHost = process.env.ROLECUE_API ?? 'localhost:8080';
const only = arg('only');
const quick = process.argv.includes('--quick');
fs.mkdirSync(out, { recursive: true });

const widths = [[360, 780, 'w360'], [768, 900, 'w768'], [1280, 800, 'w1280']];
const themes = ['light', 'dark'];

// Runs in the page. Returns a list of { rule, sev, where, detail }.
function scan() {
  const res = [];
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const desc = (el) => { const id = el.id ? `#${el.id}` : ''; const c = (typeof el.className === 'string' ? el.className : '').trim().split(/\s+/).slice(0, 2).join('.'); return `${el.tagName.toLowerCase()}${id}${c ? '.' + c : ''} "${(el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`; };
  const add = (rule, sev, el, detail) => res.push({ rule, sev, where: desc(el), detail });
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth + 1) res.push({ rule: 'page-hscroll', sev: 'S1', where: 'document', detail: `scrollWidth ${root.scrollWidth} > ${root.clientWidth}` });

  const srOnly = (el) => /(^|\s)sr-only(\s|$)/.test(String(el.className)) || !!el.closest('.sr-only');
  const hiddenTree = (el) => !!el.closest('[hidden],[inert],[aria-hidden=true],[data-state=closed]');
  const all = [...document.body.querySelectorAll('*')].filter((el) => vis(el) && !srOnly(el) && !hiddenTree(el));
  // Text clipped without an ellipsis or a scroll container.
  for (const el of all) {
    const s = getComputedStyle(el);
    if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (el.scrollWidth > el.clientWidth + 2 && (s.overflowX === 'hidden' || s.overflowX === 'clip') && s.textOverflow !== 'ellipsis' && !/line-clamp/.test(String(el.className)) && s.webkitLineClamp === 'none') add('text-clipped', 'S1', el, `${el.scrollWidth} > ${el.clientWidth}`);
  }
  // Text lines that overlap another element's text lines. Uses the real line boxes, clipped by every scrolling or hidden ancestor.
  const clip = (el, r) => { let L = r.left, T = r.top, R = r.right, B = r.bottom; for (let n = el; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const p = n.getBoundingClientRect(); if (s.overflowX !== 'visible') { L = Math.max(L, p.left); R = Math.min(R, p.right); } if (s.overflowY !== 'visible') { T = Math.max(T, p.top); B = Math.min(B, p.bottom); } } } return R - L > 1 && B - T > 1 ? { left: L, right: R, top: T, bottom: B } : null; };
  const leaves = all.filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && getComputedStyle(el).position !== 'absolute').slice(0, 600);
  const lines = leaves.map((el) => { const rg = document.createRange(); rg.selectNodeContents(el); return [...rg.getClientRects()].filter((q) => q.width > 1 && q.height > 1).map((q) => clip(el, q)).filter(Boolean); });
  const seenPair = new Set();
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
    const pinned = (e) => { for (let n = e; n; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
    if (pinned(leaves[i]) !== pinned(leaves[j])) continue;
    let hit = false;
    for (const a of lines[i]) { for (const b of lines[j]) { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (w > 4 && h > 4 && (w * h) / Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top)) > 0.3) { hit = true; break; } } if (hit) break; }
    if (hit) { const k = i + '|' + j; if (!seenPair.has(k)) { seenPair.add(k); add('text-overlap', 'S1', leaves[i], 'overlaps ' + desc(leaves[j])); } }
  }
  // Interactive controls: size, name, cursor.
  const ctl = all.filter((el) => el.matches('a[href],button,[role=button],[role=tab],[role=menuitem],input:not([type=hidden]),select,textarea,[role=checkbox],[role=switch]'));
  const mobile = innerWidth < 600;
  for (const el of ctl) {
    const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    const hitArea = (el.matches('[role=checkbox],[role=radio],[role=switch]') && getComputedStyle(el, '::after').position === 'absolute');
    if (r.width <= 1 || hitArea || (el.matches('a') && r.width >= 24 && r.height >= 14)) { /* hidden native control, padded hit area, or inline text link */ }
    else if (r.height < 24 || r.width < 24) { if (!(el.matches('a') && getComputedStyle(el).display === 'inline')) add('target-size', 'S2', el, `${Math.round(r.width)}x${Math.round(r.height)} (< 24px)`); }
    else if (mobile && (r.height < 40) && !el.matches('a') && !el.closest('table,[role=grid]')) add('target-size-mobile', 'S3', el, `${Math.round(r.width)}x${Math.round(r.height)} (< 40px on mobile)`);
    const named = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.textContent.trim() || (el.labels && el.labels.length) || el.querySelector('img[alt]:not([alt=""])') || el.getAttribute('placeholder'));
    if (!named) add('no-name', 'S1', el, 'control without an accessible name');
    if (!el.matches('input,select,textarea') && s.cursor !== 'pointer' && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[aria-disabled=true]') && !(el.matches('a') && !el.getAttribute('href'))) add('cursor', 'S3', el, `cursor ${s.cursor}`);
  }
  for (const img of document.images) if (vis(img) && img.getAttribute('alt') === null) add('img-alt', 'S2', img, 'img without alt');
  // Contrast of text against its effective background.
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); cv.canvas.width = cv.canvas.height = 1;
  const px = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (f, b) => { const a = f[3]; return [f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a), 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = px(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; } let base = px(getComputedStyle(document.body).backgroundColor); if (base[3] === 0) base = [255, 255, 255, 1]; if (!layers.length || layers[layers.length - 1][3] < 1) layers.push(base); return layers.reduceRight((acc, l) => over(l, acc)); };
  let c = 0;
  for (const el of leaves) {
    if (c++ > 250) break; const s = getComputedStyle(el); if (el.closest('[disabled],[aria-disabled=true]') || el.matches('input,textarea')) continue;
    const fg = px(s.color); if (fg[3] === 0) continue; const bg = bgOf(el); const f = over(fg, bg);
    const L1 = lum(f), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700; const large = size >= 24 || (size >= 18.66 && bold);
    if (ratio < (large ? 3 : 4.5) && !el.closest('[data-slot=skeleton]')) add('contrast', 'S2', el, `${ratio.toFixed(2)}:1 at ${size}px`);
  }
  // Fixed/sticky elements covering a lot of the viewport.
  for (const el of all) { const s = getComputedStyle(el); if (s.position === 'fixed') { const r = el.getBoundingClientRect(); if (r.width * r.height > innerWidth * innerHeight * 0.3 && !el.closest('[role=dialog],[data-radix-popper-content-wrapper],aside')) add('fixed-cover', 'S3', el, `${Math.round((r.width * r.height * 100) / (innerWidth * innerHeight))}% of viewport`); } }
  return res;
}

const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.goto(`${base}/login`);
await page.getByLabel(/email/i).first().fill(process.env.ROLECUE_EMAIL ?? 'bao.recruiter@gmail.com');
await page.locator('input[type="password"]').first().fill(process.env.ROLECUE_PASSWORD ?? '123');
await page.locator('button[type="submit"]').first().click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });

const findings = [];
async function pass(name, url, mode, w, h, tag, theme) {
  try { return await passOnce(name, url, mode, w, h, tag, theme); } catch (e) { console.log("retry", name, mode, tag, String(e).slice(0, 80)); try { return await passOnce(name, url, mode, w, h, tag, theme); } catch (e2) { console.log("failed", name, mode, tag); return 0; } }
}
async function passOnce(name, url, mode, w, h, tag, theme) {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  if (mode !== 'ok') await page.route((u) => u.host === apiHost && !/\/(me|session)\b/.test(u.pathname), async (route) => { if (mode === 'error') return route.abort('failed'); await new Promise((r) => setTimeout(r, 6000)); return route.continue(); });
  await page.setViewportSize({ width: w, height: h });
  await page.addInitScript((t) => localStorage.setItem('rolecue.workspace-preferences', JSON.stringify({ theme: t, collapsed: false })), theme);
  await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(mode === 'loading' ? 1500 : 3500);
  const key = `${name}.${mode}.${tag}.${theme}`;
  const r = await page.evaluate(scan);
  await page.screenshot({ path: path.join(out, `${key}.png`), timeout: 90000 }).catch((e) => console.log('screenshot skipped', key, String(e).slice(0, 60)));
  for (const f of r) findings.push({ route: name, mode, width: tag, theme, ...f });
  return r.length;
}
for (const [name, url] of Object.entries(routes)) {
  if (only && !name.includes(only)) continue;
  if (quick) { await pass(name, url, 'ok', 360, 780, 'w360', 'light'); await pass(name, url, 'ok', 1280, 800, 'w1280', 'light'); await pass(name, url, 'ok', 1280, 800, 'w1280', 'dark'); console.log('done', name); continue; }
  for (const [w, h, tag] of widths) for (const theme of themes) await pass(name, url, 'ok', w, h, tag, theme);
  for (const [w, h, tag] of [widths[0], widths[2]]) { await pass(name, url, 'error', w, h, tag, 'light'); await pass(name, url, 'loading', w, h, tag, 'light'); }
  console.log('done', name);
}
await browser.close();
// De-duplicate across widths/themes: one line per rule + element + detail, with where it was seen.
const merged = new Map();
for (const f of findings) { const k = `${f.rule}|${f.route}|${f.where}|${f.detail.replace(/[0-9.]+/g, '#')}`; const m = merged.get(k) ?? { ...f, seen: new Set() }; m.seen.add(`${f.mode}/${f.width}/${f.theme}`); merged.set(k, m); }
const rows = [...merged.values()].sort((a, b) => a.sev.localeCompare(b.sev) || a.route.localeCompare(b.route));
fs.writeFileSync(path.join(out, 'findings.json'), JSON.stringify(rows.map((r) => ({ ...r, seen: [...r.seen] })), null, 1));
const bySev = { S1: 0, S2: 0, S3: 0 }; rows.forEach((r) => bySev[r.sev]++);
fs.writeFileSync(path.join(out, 'findings.md'), ['| Sev | Rule | Route | Element | Detail | Seen |', '|---|---|---|---|---|---|', ...rows.map((r) => `| ${r.sev} | ${r.rule} | ${r.route} | ${r.where.replace(/\|/g, '/')} | ${r.detail.replace(/\|/g, '/')} | ${[...r.seen].slice(0, 4).join(', ')}${r.seen.size > 4 ? ' +' + (r.seen.size - 4) : ''} |`)].join('\n'));
console.log(`${rows.length} unique findings (S1 ${bySev.S1}, S2 ${bySev.S2}, S3 ${bySev.S3}) in ${out}/findings.md`);

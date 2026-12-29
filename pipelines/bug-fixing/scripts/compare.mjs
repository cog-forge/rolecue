#!/usr/bin/env node
// Captures the SAME page state on the unfixed app (before) and the fixed app (after) from a scenario file.
//
//   node pipelines/bug-fixing/scripts/compare.mjs pipelines/bug-fixing/scenarios/applications-list.mjs \
//        [--before http://127.0.0.1:3003] [--after http://127.0.0.1:3002] [--out pipelines/bug-fixing/work/<name>]
//
// A scenario default-exports { name, path, viewport?, dark?, api(url, method, body) -> data | undefined,
// user?, prepare?(page), selector? }. The API is mocked in the browser (no backend needed), and both captures
// use the same mock data, so the only difference between the two pictures is the code.
//
// Run the unfixed code from a worktree of the base commit, for example
//   git worktree add ../ui-before <base-sha>; copy frontend/.env; junction node_modules;
//   cd ../ui-before/frontend && bun x next dev --webpack --hostname 127.0.0.1 --port 3003
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const require = createRequire(resolve(repo, "frontend/package.json"));
const { chromium } = require("playwright-core");

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
// Every flag takes a value, so the scenario is the first argument that is neither a flag nor a flag's value.
const scenarioFile = argv.find((a, i) => !a.startsWith("--") && !argv[i - 1]?.startsWith("--"));
if (!scenarioFile) {
  console.error("usage: compare.mjs <scenario.mjs> [--before url] [--after url] [--out dir] [--only before|after]");
  process.exit(2);
}
const scenario = (await import(pathToFileURL(resolve(scenarioFile)).href)).default;
const bases = { before: flag("before", "http://127.0.0.1:3003"), after: flag("after", "http://127.0.0.1:3002") };
const only = flag("only", null);
const out = resolve(flag("out", `pipelines/bug-fixing/work/${scenario.name}`));
mkdirSync(out, { recursive: true });

const apiBase = process.env.API_BASE ?? "http://localhost:8091";
const defaultUser = {
  id: "22222222-2222-4222-8222-222222222222",
  full_name: "Rec Ruiter",
  email: "rec@example.com",
  image: null,
  role: "recruiter",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};

const browserPaths = [
  process.env.BROWSER_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].filter(Boolean);
const executablePath = browserPaths.find((p) => existsSync(p));
// A scenario about the microphone passes Chrome flags for a fake device.
const browser = await chromium.launch({ executablePath, args: scenario.launchArgs ?? [] });

async function capture(label) {
  const base = bases[label];
  const context = await browser.newContext({
    viewport: scenario.viewport ?? { width: 1280, height: 900 },
    colorScheme: scenario.dark ? "dark" : "light",
    permissions: scenario.permissions ?? [],
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("theme", "light");
    } catch {}
  });
  await page.route(`${apiBase}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const origin = req.headers().origin ?? base;
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "access-control-allow-headers": "Content-Type, Idempotency-Key",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    // `user: null` is a signed-out visitor: the scenario answers /auth/me itself.
    if (url.pathname === "/auth/me" && scenario.user !== null)
      return route.fulfill({ headers, json: { success: true, data: { ...defaultUser, ...(scenario.user ?? {}) } } });
    let body = null;
    try {
      body = req.postDataJSON();
    } catch {}
    const data = await scenario.api?.(url, req.method(), body, label);
    // A file instead of JSON, e.g. a preview image.
    if (data && data.__file)
      return route.fulfill({ headers, contentType: data.contentType, body: data.__file });
    if (data && data.__status)
      return route.fulfill({ status: data.__status, headers, json: data.body });
    if (data !== undefined) return route.fulfill({ headers, json: { success: true, data } });
    return route.fulfill({
      status: 404,
      headers,
      json: { success: false, error: { code: "NOT_FOUND", message: "unmocked " + url.pathname } },
    });
  });
  await page.goto(base + scenario.path, { waitUntil: "load", timeout: 120000 });
  await page.waitForTimeout(scenario.wait ?? 2500);
  if (scenario.prepare && !process.env.SKIP_PREPARE) await scenario.prepare(page, label);
  await page.waitForTimeout(scenario.settle ?? 800);
  const file = resolve(out, `${label}.png`);
  if (scenario.selector) await page.locator(scenario.selector).first().screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: scenario.fullPage === true });
  console.log(`saved ${file}`);
  await context.close();
}

try {
  for (const label of only ? [only] : ["before", "after"]) await capture(label);
} finally {
  await browser.close();
}

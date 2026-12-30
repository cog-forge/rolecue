#!/usr/bin/env node
// Takes one screenshot of a running page, for the before/after pair of a UI bug.
//
//   node pipelines/bug-fixing/scripts/shoot.mjs --url http://127.0.0.1:3002/ --out before.png \
//        [--width 1280] [--height 900] [--selector "main section"] [--wait 1500] [--full]
//
// Uses playwright-core from frontend/node_modules and a locally installed Edge or Chrome, so nothing is downloaded.
import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const require = createRequire(resolve(repo, "frontend/package.json"));
const { chromium } = require("playwright-core");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, arg, i, all) => {
    if (arg.startsWith("--")) acc.push([arg.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? true : all[i + 1]]);
    return acc;
  }, []),
);
if (!args.url || !args.out) {
  console.error("usage: shoot.mjs --url <url> --out <file.png> [--width N] [--height N] [--selector css] [--wait ms] [--full]");
  process.exit(2);
}

const browserPaths = [
  process.env.BROWSER_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
].filter(Boolean);
const executablePath = browserPaths.find((p) => existsSync(p));
if (!executablePath) {
  console.error("No Chrome or Edge found. Set BROWSER_PATH to a browser executable.");
  process.exit(2);
}

const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({
    viewport: { width: Number(args.width ?? 1280), height: Number(args.height ?? 900) },
    colorScheme: args.dark ? "dark" : "light",
  });
  await page.goto(args.url, { waitUntil: "networkidle" });
  await page.waitForTimeout(Number(args.wait ?? 1500));
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  if (args.selector && args.selector !== true) {
    await page.locator(args.selector).first().screenshot({ path: args.out });
  } else {
    await page.screenshot({ path: args.out, fullPage: args.full === true });
  }
  console.log(`saved ${args.out}`);
} finally {
  await browser.close();
}

import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
const file = process.argv[2],
  tag = process.argv[3] ?? "room";
if (!file || !/^[\w-]+$/.test(tag))
  throw Error("Expected VRM path or --empty and optional run name");
const empty = file === "--empty";
const bytes = empty ? null : readFileSync(file);
mkdirSync(".cache", { recursive: true });
execFileSync(
  "bun",
  [
    "build",
    "scripts/bench/room.tsx",
    "--minify",
    "--production",
    "--outfile=.cache/room.js",
  ],
  { stdio: "inherit" },
);
const b = await chromium.launch({
  headless: false,
  args: ["--enable-precise-memory-info", "--mute-audio"],
});
try {
  const page = await b.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: "no-preference",
  });
  page.on("pageerror", (e) => console.error(e.message.slice(0, 150)));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:4450") return route.abort();
    const path = url.pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><body style="margin:0;height:100vh"><script type=module src="/room.js"></script>',
      });
    if (path === "/model" && bytes) return route.fulfill({ body: bytes });
    return route
      .fulfill({
        path: path === "/room.js" ? ".cache/room.js" : "public" + path,
      })
      .catch(() => route.abort());
  });
  await page.goto("http://127.0.0.1:4450/" + (empty ? "?empty" : ""));
  await page.waitForFunction(() => window.benchResult, null, {
    timeout: 120000,
  });
  const data = {
    cpu: os.cpus()[0].model,
    os: os.platform() + " " + os.release(),
    viewport: "1280x720",
    ramGiB: Math.round(os.totalmem() / 2 ** 30),
    browser: b.version(),
    empty,
    bundleBytes: statSync(".cache/room.js").size,
    ...(await page.evaluate(() => window.benchResult)),
  };
  console.log(data.renderer, data.loadMs);
  console.table({ intro: data.intro, conversation: data.conversation });
  writeFileSync(".cache/" + tag + ".json", JSON.stringify(data, null, 2));
  await page.screenshot({ path: ".cache/" + tag + ".png" });
} finally {
  await b.close();
}

// Headless driver for the running local app. Sessions and screenshots go to E2E_DIR, outside the repo.
const path = require("path"), fs = require("fs"), os = require("os");
const repo = path.resolve(__dirname, "../../../..");
const dir = process.env.E2E_DIR || path.join(os.tmpdir(), "rolecue-e2e");
for (const d of ["state", "shots"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
const { chromium } = require(require.resolve("playwright-core", { paths: [repo + "/frontend"] }));
const base = process.env.E2E_BASE || "http://localhost:3000", apiBase = process.env.E2E_API || "http://localhost:8080";
const exe = [process.env.BROWSER_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find((p) => p && fs.existsSync(p));
// open("bao.recruiter" | "bao.candidate" | "bao.admin" | "guest")
async function open(who, { width = 1440, height = 900, args = [] } = {}) {
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(args.length ? args : ["--disable-gpu"])] });
  const state = path.join(dir, "state", who + ".json");
  const ctx = await browser.newContext({ viewport: { width, height }, baseURL: base, storageState: who !== "guest" && fs.existsSync(state) ? state : undefined, permissions: ["microphone", "camera"] });
  if (who !== "guest" && !fs.existsSync(state)) {
    const r = await ctx.request.post("/api/auth/sign-in/email", { headers: { Origin: base }, data: { email: who + "@gmail.com", password: process.env.E2E_PASSWORD || "123" } });
    if (!r.ok()) throw new Error("login " + who + " " + r.status());
    await ctx.storageState({ path: state });
  }
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push("pageerror " + e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && problems.push("console " + m.text().slice(0, 200)));
  page.on("response", async (r) => { if (r.status() >= 400) problems.push(r.status() + " " + r.request().method() + " " + r.url().replace(base, "") + " " + (await r.text().catch(() => "")).slice(0, 200)); });
  const settle = async (ms = 1200) => { await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(ms); };
  const go = async (url) => { await page.goto(url, { waitUntil: "domcontentloaded" }); await settle(); };
  const shot = (name, full = true) => page.screenshot({ path: path.join(dir, "shots", name + ".png"), fullPage: full });
  const text = async (sel = "main") => (await page.locator(sel).first().innerText().catch(() => page.locator("body").innerText())).replace(/\n{2,}/g, "\n");
  const api = async (method, url, data) => { const r = await ctx.request.fetch(apiBase + url, { method, data, headers: { Origin: base } }); return { status: r.status(), body: await r.json().catch(() => null) }; };
  const done = async () => { if (problems.length) console.log("PROBLEMS:\n" + [...new Set(problems)].slice(0, 15).join("\n")); await browser.close(); };
  return { browser, ctx, page, go, settle, shot, text, api, done, problems, dir };
}
async function crop(src, out, [x, y, w, h]) {
  const browser = await chromium.launch({ executablePath: exe });
  const page = await browser.newPage();
  await page.setContent('<body style="margin:0"><img src="data:image/png;base64,' + fs.readFileSync(src).toString("base64") + '"></body>');
  const size = await page.locator("img").evaluate((i) => ({ width: i.naturalWidth, height: i.naturalHeight }));
  await page.setViewportSize(size);
  await page.screenshot({ path: out, clip: { x, y, width: Math.min(w, size.width - x), height: Math.min(h, size.height - y) } });
  await browser.close();
}
module.exports = { open, crop, dir, repo };

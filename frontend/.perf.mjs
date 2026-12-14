import { chromium } from "playwright";
const POSTING = process.env.POSTING || "6c5c2e66-53b0-8841-8937-3cde87a44955";
const browser = await chromium.launch({
  executablePath:
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
let T0 = 0;
const ev = [];
const mark = (s) => ev.push(`${String(Date.now() - T0).padStart(6)}ms  ${s}`);
page.on("request", (r) => {
  if (
    /localhost:8080/.test(r.url()) &&
    r.method() !== "OPTIONS" &&
    /reusable-bank|bulk/.test(r.url())
  ) {
    r.__t = Date.now();
    mark(`→ ${r.method()} ${r.url().split("8080").pop()}`);
  }
});
page.on("response", (r) => {
  const q = r.request();
  if (q.__t)
    mark(
      `← ${r.status()} ${r.url().split("8080").pop()}  (${Date.now() - q.__t}ms)`,
    );
});
await page.goto("http://localhost:3000/login");
await page.getByLabel(/email/i).first().fill("bao.recruiter@gmail.com");
await page.locator('input[type="password"]').first().fill("123");
await page.locator('button[type="submit"]').first().click();
await page.waitForURL((u) => !u.pathname.startsWith("/login"), {
  timeout: 90000,
});
await page.goto(
  `http://localhost:3000/recruiter/job-postings/${POSTING}/questions`,
);
const btn = page.getByRole("button", { name: /Save \d+ new to Bank/ });
await btn.waitFor();
T0 = Date.now();
await btn.click();
mark("click Save N new to Bank");
const dlg = page.getByRole("dialog");
await dlg.waitFor();
mark("dialog visible (skeleton)");
// "usable": the question rows are on screen
await dlg
  .locator("textarea, [data-slot='select-trigger'], li, tr")
  .first()
  .waitFor({ timeout: 120000 })
  .catch(() => {});
mark("first row element on screen");
await page
  .waitForFunction(
    () => !document.querySelector('[role="dialog"] .animate-pulse'),
    null,
    { timeout: 120000 },
  )
  .catch(() => {});
mark("no skeleton left in dialog");
const confirm = dlg.getByRole("button", { name: /confirm save/i });
await page
  .waitForFunction(
    () => {
      const b = [...document.querySelectorAll('[role="dialog"] button')].find(
        (x) => /confirm save/i.test(x.textContent),
      );
      return b && !b.disabled;
    },
    null,
    { timeout: 120000 },
  )
  .then(() => mark("Confirm save enabled"))
  .catch(() => mark("Confirm save STILL disabled after 120s"));
console.log(ev.join("\n"));
await page.screenshot({ path: process.env.TEMP + "/bulk2.png" });
await browser.close();

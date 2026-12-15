import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath:
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto("http://localhost:3000/login");
await page.getByLabel(/email/i).first().fill("bao.recruiter@gmail.com");
await page.locator('input[type="password"]').first().fill("123");
await page.locator('button[type="submit"]').first().click();
await page.waitForURL((u) => !u.pathname.startsWith("/login"), {
  timeout: 60000,
});

await page.goto("http://localhost:3000/recruiter/question-bank");
await page
  .getByRole("button", { name: /filter/i })
  .first()
  .waitFor({ timeout: 60000 });

await page.evaluate(() => {
  window.__log = [];
  const t0 = performance.now();
  const snap = () => {
    const dlg = document.querySelectorAll('[role="dialog"]');
    return JSON.stringify({
      dialogs: [...dlg].map((d) => d.getAttribute("data-state")),
      morph: !!document.querySelector('[class*="min-h-[60vh]"]'),
      url: location.search.slice(0, 60),
    });
  };
  let last = "";
  new MutationObserver(() => {
    const s = snap();
    if (s !== last) {
      last = s;
      window.__log.push(`${Math.round(performance.now() - t0)}ms ${s}`);
    }
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
  });
});

await page
  .getByRole("button", { name: /filter/i })
  .first()
  .click();
await page.getByRole("dialog").waitFor();
// pick the first checkbox in the list editor
await page.getByRole("dialog").getByRole("checkbox").first().click();
await page.waitForTimeout(800);
await page.evaluate(() => window.__log.push("---- click Apply"));
await page
  .getByRole("dialog")
  .getByRole("button", { name: /^apply$/i })
  .click();
await page.waitForTimeout(4000);
console.log((await page.evaluate(() => window.__log)).join("\n"));
await browser.close();

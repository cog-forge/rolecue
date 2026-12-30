// node fields.cjs <account> <path> [--open "Button"] [--submit "Button"]
// Types bad values into every text/number field and reports those that raise no visible error.
const { open } = require("./lib.cjs");
const [who, url] = process.argv.slice(2);
const opt = (n) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : null; };
const TEXT = [["empty", ""], ["spaces", "     "], ["1char", "a"], ["digits", "123456"], ["symbols", "!@#$%^&*"], ["script", "<script>alert(1)</script>"], ["long", "x".repeat(5001)]];
const NUMBER = [["empty", ""], ["neg", "-1"], ["zero", "0"], ["decimal", "1.5"], ["huge", "999999999999"], ["letters", "abc"]];
(async () => {
  const c = await open(who); const p = c.page;
  await c.go(url);
  if (opt("open")) { await p.getByRole("button", { name: opt("open") }).or(p.getByRole("link", { name: opt("open") })).first().click(); await c.settle(); }
  const dialog = p.getByRole("dialog");
  const root = (await dialog.count()) ? dialog.first() : p.locator("main");
  const fields = root.locator("input:visible:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea:visible");
  const submit = opt("submit");
  const errors = async () => (await root.locator('p.text-destructive, [role=alert], [data-slot=field-error]').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
  const n = Math.min(await fields.count(), 12);
  console.log(`${url}: ${n} field(s)`);
  for (let i = 0; i < n; i++) {
    const f = fields.nth(i);
    if (!(await f.isEditable().catch(() => false))) continue;
    const info = await f.evaluate((e) => ({ label: (e.labels?.[0]?.innerText || e.getAttribute("aria-label") || e.placeholder || e.name || e.type).trim().slice(0, 40), numeric: e.type === "number" || e.inputMode === "numeric" || e.inputMode === "decimal" }));
    const original = await f.inputValue();
    const silent = [], changed = [];
    for (const [name, value] of info.numeric ? NUMBER : TEXT) {
      try {
        await f.fill(value, { timeout: 3000 }); await f.blur();
        if (submit) await root.getByRole("button", { name: submit }).first().click({ timeout: 2000 }).catch(() => {});
        await p.waitForTimeout(250);
        const kept = await f.inputValue({ timeout: 2000 });
        const flagged = (await f.getAttribute("aria-invalid")) === "true" || (await errors()).length > 0;
        if (kept !== value) changed.push(`${name}->"${kept.slice(0, 20)}"(${kept.length})`);
        else if (!flagged) silent.push(name);
      } catch { silent.push(name + "?"); break; }
    }
    console.log(`- [${info.label.replace(/\n/g, " ")}] no error: ${silent.join(", ") || "none"}${changed.length ? " | changed: " + changed.join(", ") : ""}`);
    await f.fill(original).catch(() => {});
  }
  c.problems.length = 0; await c.done();
})();

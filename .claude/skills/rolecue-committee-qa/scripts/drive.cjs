// node drive.cjs <account> <roomPath> <prefix> <seconds> : plays the candidate, logging every screen change.
const { open, dir: c_dir } = require("./lib.cjs"); const [who, url, prefix, secs] = process.argv.slice(2);
(async () => {
  const c = await open(who, { height: 900, args: ["--use-file-for-fake-audio-capture=" + (process.env.E2E_AUDIO || require("path").join(__dirname, "../assets/answer.wav")), "--autoplay-policy=no-user-gesture-required"] }); const p = c.page;
  await c.go(url);
  let last = "", n = 0, since = Date.now(); const t0 = Date.now();
  while ((Date.now() - t0) / 1000 < Number(secs)) {
    const body = (await c.text("body")).replace(/\n+/g, " / ").replace(/\b\d{1,2}:\d{2}\b/g, "T").slice(0, 900);
    const btns = (await p.locator("button:visible").evaluateAll((b) => b.map((x) => (x.getAttribute("aria-label") || x.innerText).trim() + (x.disabled ? "(off)" : "")))).filter((x) => x && !/devtools|Dev Tools/i.test(x));
    const key = body + btns.join();
    if (key !== last) { last = key; n++; since = Date.now(); await c.shot(prefix + n, false); console.log(`\n#${n} t=${Math.round((Date.now() - t0) / 1000)}s ${p.url().replace("http://localhost:3000", "")}\n${body}\nBTN: ${btns.join(" | ")}`); }
    if (!/\/room/.test(p.url())) { console.log("LEFT ROOM"); break; }
    const tap = async (re, after = 0) => { const b = p.getByRole("button", { name: re }).first(); if ((Date.now() - since) / 1000 >= after && (await b.isVisible().catch(() => false)) && (await b.isEnabled().catch(() => false))) { console.log("CLICK", re); await b.click().catch(() => {}); since = Date.now(); return true; } return false; };
    (/Question 2 of 3/.test(body) && (await tap(/^Skip( question)?$/i, 6))) || (await tap(/^Send$/i, 3)) || (await tap(/I'm ready|Begin|Resume|Continue|Rejoin|Enter room/i, 3)) || (await tap(/^Done$|Finish answer|Send answer|Submit answer|Stop answering|I'm done|Confirm answer|Confirm|Keep answer|Next question/i, 22));
    await p.waitForTimeout(4000);
  }
  await c.done();
})();

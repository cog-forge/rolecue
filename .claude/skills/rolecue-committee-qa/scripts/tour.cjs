// node tour.cjs <account> <prefix> <path...> : visit pages, screenshot each, print short text and HTTP/console problems.
const { open } = require("./lib.cjs"); const [who, pre, ...paths] = process.argv.slice(2);
(async () => {
  const c = await open(who, { height: 900 });
  for (const u of paths) { c.problems.length = 0; await c.go(u); await c.shot(pre + u.replace(/\W+/g, "-")); console.log(`== ${u} -> ${c.page.url().slice(21)}\n` + (await c.text()).replace(/\n+/g, " / ").slice(0, 260)); if (c.problems.length) console.log("  ! " + [...new Set(c.problems)].slice(0, 3).join(" || ").slice(0, 400)); }
  c.problems.length = 0; await c.done();
})();

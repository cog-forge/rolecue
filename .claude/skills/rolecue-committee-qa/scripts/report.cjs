// node report.cjs spec.cjs [--post] : crops the evidence, writes work/<slug>/bug.json and posts it.
// A spec exports [{ slug, title, area, severity, description, steps, expected, proposedFix, notes, images: [{ shot, crop?: [x, y, w, h], caption }] }].
const path = require("path"), fs = require("fs"), { execFileSync } = require("child_process");
const { dir: e2eDir, repo, crop } = require("./lib.cjs");
const specs = require(path.resolve(process.argv[2]));
(async () => { for (const { slug, images, ...bug } of specs) {
  const dir = `${repo}/pipelines/bug-report/work/${slug}`; fs.mkdirSync(dir, { recursive: true });
  bug.images = await Promise.all(images.map(async (im, i) => {
    const file = `${i + 1}.png`, src = path.join(e2eDir, "shots", im.shot + ".png");
    if (im.crop) await crop(src, `${dir}/${file}`, im.crop);
    else fs.copyFileSync(src, `${dir}/${file}`);
    return { file, caption: im.caption };
  }));
  fs.writeFileSync(`${dir}/bug.json`, JSON.stringify(bug, null, 2));
  const args = [`${repo}/pipelines/bug-report/scripts/report-bug.mjs`, `${dir}/bug.json`];
  if (!process.argv.includes("--post")) args.push("--dry-run");
  try { console.log(slug, execFileSync("node", args, { encoding: "utf8" }).trim().split("\n").pop()); }
  catch (e) { console.log(slug, "FAILED", String(e.stderr).slice(0, 200)); }
} })();

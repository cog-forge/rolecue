#!/usr/bin/env node
// Posts ONE UI bug to the results channel as ONE Discord message: what the bug is, then the before and
// after pictures, each with a short description.
//
//   node pipelines/bug-fixing/scripts/post-bug.mjs <bug.json> [--dry-run] [--force]
//
// bug.json (see templates/bug.example.json):
//   { "title", "bug", "cause", "fix", "before": { "image", "caption" }, "after": { "image", "caption" },
//     "pr": "https://github.com/...", "channel": "<discord channel id>" }
//
// The bot token is read from secrets/discord-token.txt (or DISCORD_TOKEN) and never printed.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
const force = process.argv.includes("--force");
const dryRun = process.argv.includes("--dry-run");
if (!file) {
  console.error("usage: post-bug.mjs <bug.json> [--dry-run] [--force]");
  process.exit(2);
}
const specPath = resolve(file);
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const base = dirname(specPath);

for (const key of ["title", "bug", "before", "after"]) {
  if (!spec[key]) {
    console.error(`bug.json is missing "${key}"`);
    process.exit(2);
  }
}
const channel = spec.channel ?? process.env.DISCORD_RESULTS_CHANNEL ?? "1582335146370138122";

const image = (entry) => {
  const path = resolve(base, entry.image);
  if (!existsSync(path)) {
    console.error(`image not found: ${path}`);
    process.exit(2);
  }
  return path;
};
const beforePath = image(spec.before);
const afterPath = image(spec.after);

// Discord caps a message at 2000 characters; the three parts below stay well inside it for a normal bug.
const lines = [
  `🐞 **${spec.title}**`,
  "",
  `**Lỗi:** ${spec.bug}`,
  spec.cause ? `**Nguyên nhân:** ${spec.cause}` : null,
  spec.fix ? `**Cách sửa:** ${spec.fix}` : null,
  "",
  `🔴 **Before** (ảnh 1): ${spec.before.caption ?? ""}`,
  `🟢 **After** (ảnh 2): ${spec.after.caption ?? ""}`,
  spec.mock ? "\n_Ảnh chụp từ app thật; dữ liệu API là dữ liệu mẫu (mock), giống nhau ở cả hai ảnh._" : null,
  spec.pr ? `PR: ${spec.pr}` : null,
].filter((l) => l !== null);
const content = lines.join("\n");
if (content.length > 2000) {
  console.error(`message is ${content.length} characters; Discord allows 2000. Shorten the description.`);
  process.exit(2);
}

if (dryRun) {
  console.log(content);
  console.log(`\n[dry run] would post to channel ${channel} with ${basename(beforePath)} and ${basename(afterPath)}`);
  process.exit(0);
}

// posted.json marks a bug as already sent, so running the command twice does not post it twice.
const receipt = resolve(base, "posted.json");
if (existsSync(receipt) && !force) {
  console.error(`already posted: ${JSON.parse(readFileSync(receipt, "utf8")).link} (use --force to post again)`);
  process.exit(2);
}

const token = (process.env.DISCORD_TOKEN ?? readFileSync(resolve(repo, "../secrets/discord-token.txt"), "utf8")).trim();
const form = new FormData();
form.append(
  "payload_json",
  JSON.stringify({
    content,
    allowed_mentions: { parse: [] },
    attachments: [
      { id: 0, filename: "1-before.png", description: spec.before.caption ?? "before" },
      { id: 1, filename: "2-after.png", description: spec.after.caption ?? "after" },
    ],
  }),
);
form.append("files[0]", new Blob([readFileSync(beforePath)], { type: "image/png" }), "1-before.png");
form.append("files[1]", new Blob([readFileSync(afterPath)], { type: "image/png" }), "2-after.png");

const res = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, {
  method: "POST",
  headers: { Authorization: `Bot ${token}` },
  body: form,
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Discord answered ${res.status}: ${body.message ?? "error"} (code ${body.code ?? "?"})`);
  process.exit(1);
}
const link = `https://discord.com/channels/1372586485240565821/${channel}/${body.id}`;
writeFileSync(receipt, JSON.stringify({ link, postedAt: new Date().toISOString() }, null, 2));
console.log(`posted: ${link}`);

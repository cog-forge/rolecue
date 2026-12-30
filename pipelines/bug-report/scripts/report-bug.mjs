#!/usr/bin/env node
// Posts ONE open (unfixed) bug to the team's bug channel as ONE Discord message: description + evidence pictures,
// so another member can pick it up and fix it. For fixed bugs with before/after proof use ../../bug-fixing.
//
//   node pipelines/bug-report/scripts/report-bug.mjs <bug.json> [--dry-run] [--force]
//
// The bot token is read from ../secrets/discord-token.txt (or DISCORD_TOKEN) and never printed.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GUILD = "1372586485240565821";
const DEFAULT_CHANNEL = "1582571329452904530";
const TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const force = args.includes("--force");
const file = args.find((a) => !a.startsWith("--"));

const fail = (message, code = 2) => {
  console.error(message);
  process.exit(code);
};
if (!file) fail("usage: report-bug.mjs <bug.json> [--dry-run] [--force]");

const specPath = resolve(file);
const base = dirname(specPath);
const spec = JSON.parse(readFileSync(specPath, "utf8"));

for (const key of ["title", "description", "expected", "proposedFix"]) {
  if (!spec[key]) fail(`bug.json is missing "${key}"`);
}
if (
  !Array.isArray(spec.images) ||
  spec.images.length < 1 ||
  spec.images.length > 10
) {
  fail('bug.json needs "images": 1 to 10 evidence pictures');
}

const images = spec.images.map((entry, i) => {
  const path = resolve(base, entry.file ?? "");
  const ext = extname(path).toLowerCase();
  if (!TYPES[ext]) fail(`not a picture: ${path}`);
  if (!existsSync(path)) fail(`image not found: ${path}`);
  return {
    path,
    type: TYPES[ext],
    name: `evidence-${i + 1}${ext}`,
    caption: entry.caption ?? "",
  };
});

// Optional documents sent with the pictures, such as a spec.
const docs = (spec.files ?? []).map((entry) => {
  const path = resolve(base, entry);
  if (extname(path).toLowerCase() !== ".md")
    fail(`only .md files can be attached: ${path}`);
  if (!existsSync(path)) fail(`file not found: ${path}`);
  return { path, type: "text/markdown", name: basename(path) };
});
const uploads = [...images, ...docs];

const content = [
  `🐞 **${spec.title}**`,
  [
    spec.area && `Khu vực: ${spec.area}`,
    spec.severity && `Mức độ: ${spec.severity}`,
  ]
    .filter(Boolean)
    .join(" · "),
  "",
  `**Mô tả:** ${spec.description}`,
  spec.steps?.length
    ? `**Cách tái hiện:**\n${spec.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
    : null,
  `**Mong đợi:** ${spec.expected}`,
  `**Đề xuất sửa (propose fix):** ${spec.proposedFix}`,
  spec.notes ? `**Ghi chú:** ${spec.notes}` : null,
  "",
  ...images.map((img, i) => `📎 Ảnh ${i + 1}: ${img.caption}`),
]
  .filter((line) => line !== null && line !== undefined)
  .join("\n");
// Discord caps a message at 2000 characters.
if (content.length > 2000)
  fail(
    `message is ${content.length} characters; Discord allows 2000. Shorten it.`,
  );

const channel = spec.channel ?? DEFAULT_CHANNEL;
if (dryRun) {
  console.log(content);
  console.log(
    `\n[dry run] would post to channel ${channel} with ${images.length} picture(s) and ${docs.length} file(s)`,
  );
  process.exit(0);
}

// posted.json marks a bug as already sent, so running the command twice does not post it twice.
const receipt = resolve(base, "posted.json");
if (existsSync(receipt) && !force) {
  fail(
    `already posted: ${JSON.parse(readFileSync(receipt, "utf8")).link} (use --force to post again)`,
  );
}

const token = (
  process.env.DISCORD_TOKEN ??
  readFileSync(resolve(repo, "../secrets/discord-token.txt"), "utf8")
).trim();
const form = new FormData();
form.append(
  "payload_json",
  JSON.stringify({
    content,
    allowed_mentions: { parse: [] },
    attachments: uploads.map((u, id) => ({
      id,
      filename: u.name,
      description: (u.caption || u.name).slice(0, 1024),
    })),
  }),
);
uploads.forEach((img, i) =>
  form.append(
    `files[${i}]`,
    new Blob([readFileSync(img.path)], { type: img.type }),
    img.name,
  ),
);

const res = await fetch(
  `https://discord.com/api/v10/channels/${channel}/messages`,
  {
    method: "POST",
    headers: { Authorization: `Bot ${token}` },
    body: form,
  },
);
const body = await res.json().catch(() => ({}));
if (!res.ok)
  fail(
    `Discord answered ${res.status}: ${body.message ?? "error"} (code ${body.code ?? "?"})`,
    1,
  );

const link = `https://discord.com/channels/${GUILD}/${channel}/${body.id}`;
writeFileSync(
  receipt,
  JSON.stringify({ link, postedAt: new Date().toISOString() }, null, 2),
);
console.log(`posted: ${link} (${body.attachments?.length ?? 0} attachment(s))`);

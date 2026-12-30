#!/usr/bin/env node
// Claims a bug before work starts: puts a heart on the Discord message that reported it.
// A message that already has a heart (someone else is on it) or a DONE reply is left alone.
//
//   node pipelines/bug-fixing/scripts/claim.mjs <message link> [--dry-run]
//
// Exit codes: 0 claimed (or already claimed by this checkout), 3 taken or finished, 1 error.
// work/claims.json lists the messages this checkout claimed, so a re-run does not mistake its own heart for
// someone else's. The bot token is read from secrets/discord-token.txt (or DISCORD_TOKEN) and never printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const ledgerPath = resolve(here, "../work/claims.json");
const HEART = encodeURIComponent("❤️");
const HEARTS = /[❤♥🧡💛💚💙💜🖤🤍🤎🩷🩵🩶💖💗💓💕💘💝]/u;

const dryRun = process.argv.includes("--dry-run");
const link = process.argv.slice(2).find((a) => !a.startsWith("--"));
const match = /^https:\/\/discord\.com\/channels\/\d+\/(\d+)\/(\d+)$/.exec(
  link ?? "",
);
if (!match) {
  console.error("usage: claim.mjs <message link> [--dry-run]");
  process.exit(2);
}
const [, channel, message] = match;
const token = (
  process.env.DISCORD_TOKEN ??
  readFileSync(resolve(repo, "../secrets/discord-token.txt"), "utf8")
).trim();

async function api(path, init = {}) {
  for (;;) {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      ...init,
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
    });
    const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, (body.retry_after ?? 1) * 1000));
      continue;
    }
    if (!res.ok)
      throw new Error(
        `Discord answered ${res.status}: ${body.message ?? "error"} (code ${body.code ?? "?"})`,
      );
    return body;
  }
}

async function hasDoneReply() {
  let after = message;
  for (;;) {
    const page = await api(
      `/channels/${channel}/messages?after=${after}&limit=100`,
    );
    if (
      page.some(
        (m) =>
          m.content.trim().toUpperCase() === "DONE" &&
          m.message_reference?.message_id === message,
      )
    )
      return true;
    if (page.length < 100) return false;
    after = page.reduce(
      (max, m) => (BigInt(m.id) > BigInt(max) ? m.id : max),
      after,
    );
  }
}

const hearts = async () =>
  (
    (await api(`/channels/${channel}/messages/${message}`)).reactions ?? []
  ).filter((r) => HEARTS.test(r.emoji.name));

const ledger = existsSync(ledgerPath)
  ? JSON.parse(readFileSync(ledgerPath, "utf8"))
  : {};
try {
  if (ledger[message]) {
    console.log(`already claimed here: ${link}`);
    process.exit(0);
  }
  if ((await hearts()).length > 0) {
    console.log(`taken, has a heart: ${link}`);
    process.exit(3);
  }
  if (await hasDoneReply()) {
    console.log(`finished, has a DONE reply: ${link}`);
    process.exit(3);
  }
  if (dryRun) {
    console.log(`[dry run] would claim ${link}`);
    process.exit(0);
  }
  const reaction = `/channels/${channel}/messages/${message}/reactions/${HEART}/@me`;
  await api(reaction, { method: "PUT" });
  // Someone may have added a heart between the check and ours: back off and leave the bug to them.
  const now = await hearts();
  if (now.length > 1 || now.some((r) => r.count > 1)) {
    await api(reaction, { method: "DELETE" });
    console.log(`taken while claiming: ${link}`);
    process.exit(3);
  }
  ledger[message] = { link, claimedAt: new Date().toISOString() };
  mkdirSync(dirname(ledgerPath), { recursive: true });
  writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2));
  console.log(`claimed: ${link}`);
} catch (error) {
  console.error(`failed: ${link}: ${error.message}`);
  process.exit(1);
}

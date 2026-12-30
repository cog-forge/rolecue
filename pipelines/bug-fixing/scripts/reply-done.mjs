#!/usr/bin/env node
// Replies "DONE" to the Discord message that reported a bug, once that bug is finished.
//
//   node pipelines/bug-fixing/scripts/reply-done.mjs <bug.json | message link> ... [--dry-run]
//
// A bug.json names the reports it closes in "source": ["https://discord.com/channels/<guild>/<channel>/<message>"].
// A message link can be passed directly for a finished item that has no pictures.
// A message that already has the bot's DONE reply is skipped, so running this twice is safe.
//
// The bot token is read from secrets/discord-token.txt (or DISCORD_TOKEN) and never printed.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const dryRun = process.argv.includes("--dry-run");
const args = process.argv.slice(2).filter((a) => a !== "--dry-run");
if (args.length === 0) {
  console.error("usage: reply-done.mjs <bug.json | message link> ... [--dry-run]");
  process.exit(2);
}

const LINK = /^https:\/\/discord\.com\/channels\/\d+\/(\d+)\/(\d+)$/;
const targets = args.flatMap((arg) => {
  const links = LINK.test(arg) ? [arg] : (JSON.parse(readFileSync(resolve(arg), "utf8")).source ?? []);
  if (links.length === 0) console.log(`no "source" message in ${arg}: nothing to reply to`);
  return links.map((link) => {
    const match = LINK.exec(link);
    if (!match) {
      console.error(`not a Discord message link: ${link}`);
      process.exit(2);
    }
    return { channel: match[1], message: match[2], link };
  });
});

if (dryRun) {
  for (const t of targets) console.log(`[dry run] would reply DONE to ${t.link}`);
  process.exit(0);
}

const token = (process.env.DISCORD_TOKEN ?? readFileSync(resolve(repo, "../secrets/discord-token.txt"), "utf8")).trim();

async function api(path, init = {}) {
  for (;;) {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      ...init,
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, (body.retry_after ?? 1) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Discord answered ${res.status}: ${body.message ?? "error"} (code ${body.code ?? "?"})`);
    return body;
  }
}

async function alreadyDone({ channel, message }, botId) {
  let after = message;
  for (;;) {
    const page = await api(`/channels/${channel}/messages?after=${after}&limit=100`);
    if (page.some((m) => m.author.id === botId && m.content === "DONE" && m.message_reference?.message_id === message))
      return true;
    if (page.length < 100) return false;
    after = page.reduce((max, m) => (BigInt(m.id) > BigInt(max) ? m.id : max), after);
  }
}

const bot = await api("/users/@me");
let failed = 0;
for (const target of targets) {
  try {
    if (await alreadyDone(target, bot.id)) {
      console.log(`skipped, already DONE: ${target.link}`);
      continue;
    }
    await api(`/channels/${target.channel}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content: "DONE",
        message_reference: { message_id: target.message, fail_if_not_exists: true },
        allowed_mentions: { parse: [], replied_user: false },
      }),
    });
    console.log(`replied DONE: ${target.link}`);
  } catch (error) {
    failed += 1;
    console.error(`failed: ${target.link}: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);

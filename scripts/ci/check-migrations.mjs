#!/usr/bin/env node
// Guards api/migrations against the two ways parallel pull requests broke main: two migrations with the same number,
// and a new migration numbered at or below one the base branch already has (databases past it would never run it).
//
// Usage: node scripts/ci/check-migrations.mjs [--base <git ref>]
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const DIRECTORY = "api/migrations";
const MIGRATION = /^(\d+)_(.+)\.(up|down)\.sql$/;

/** @returns {string[]} one message per problem; empty means the set is fine. */
export function check(files, baseFiles) {
  const problems = [];
  const versions = new Map();
  for (const file of files) {
    if (!/^\d/.test(file)) continue; // seeds and notes live in the same folder
    const match = MIGRATION.exec(file);
    if (!match) {
      problems.push(`${file}: expected <number>_<name>.up.sql or .down.sql`);
      continue;
    }
    const [, number, name, direction] = match;
    const version = Number(number);
    const entry = versions.get(version) ?? { up: [], down: [] };
    entry[direction].push(name);
    versions.set(version, entry);
  }
  for (const [version, { up, down }] of versions) {
    if (up.length > 1 || down.length > 1)
      problems.push(
        `migration ${version} is used more than once: ${[...new Set([...up, ...down])].join(", ")}`,
      );
    else if (up[0] !== down[0])
      problems.push(
        `migration ${version} needs one .up.sql and one .down.sql with the same name`,
      );
  }
  if (!baseFiles) return problems;

  const merged = baseFiles.filter((file) => MIGRATION.test(file));
  const present = new Set(files);
  for (const file of merged)
    if (!present.has(file))
      problems.push(
        `${file} is already on the base branch and was removed or renamed`,
      );
  const highest = Math.max(
    0,
    ...merged.map((file) => Number(MIGRATION.exec(file)[1])),
  );
  const known = new Set(merged);
  for (const file of files) {
    const match = MIGRATION.exec(file);
    if (!match || known.has(file)) continue;
    if (Number(match[1]) <= highest)
      problems.push(
        `${file}: new migrations must be numbered above ${highest}, the highest on the base branch`,
      );
  }
  return problems;
}

function main(args) {
  const base = args[0] === "--base" ? args[1] : undefined;
  const files = readdirSync(DIRECTORY);
  const baseFiles =
    base &&
    execFileSync(
      "git",
      ["ls-tree", "--name-only", base, `${DIRECTORY}/`],
      { encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean)
      .map((path) => basename(path));
  const problems = check(files, baseFiles);
  for (const problem of problems) console.error(`::error::${problem}`);
  if (problems.length) process.exitCode = 1;
  else console.log(`Migration numbering is consistent (${files.length} files).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2));

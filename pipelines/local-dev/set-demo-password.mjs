#!/usr/bin/env bun
/**
 * Updates the credential password for the 15 local demo accounts in PostgreSQL
 * using Better Auth's own scrypt password hasher (local dev only).
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..", "..");

function parseEnv(filePath) {
  const map = {};
  if (!existsSync(filePath)) return map;
  for (const raw of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    map[line.slice(0, eq).trim()] = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
  }
  return map;
}

const password = process.argv[2] || "123";
const env = parseEnv(path.join(rootDir, ".env"));
const dbPort = env.DB_PORT || "5432";
const connectionString = `postgres://${encodeURIComponent(env.DB_USERNAME)}:${encodeURIComponent(env.DB_PASSWORD)}@127.0.0.1:${dbPort}/${env.DB_DATABASE}?sslmode=disable`;

const requireAuth = createRequire(path.join(rootDir, "auth", "package.json"));
const { Client } = requireAuth("pg");
const { hashPassword } = await import(requireAuth.resolve("better-auth/crypto"));

const demoEmails = ["bao", "nam", "khang", "anh", "trong"].flatMap((handle) =>
  ["admin", "recruiter", "candidate"].map((role) => `${handle}.${role}@gmail.com`),
);

const hashed = await hashPassword(password);
const db = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
await db.connect();
try {
  const res = await db.query(
    `UPDATE public.accounts a
        SET password = $1, updated_at = now()
       FROM public.users u
      WHERE a.user_id = u.id
        AND a.provider_id = 'credential'
        AND u.email = ANY($2::text[])`,
    [hashed, demoEmails],
  );
  console.log(`Updated local demo password for ${res.rowCount} accounts.`);
} finally {
  await db.end();
}

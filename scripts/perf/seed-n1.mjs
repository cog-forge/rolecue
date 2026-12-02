import { createHash, randomUUID } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const authRequire = createRequire(
  new URL("../../auth/package.json", import.meta.url),
);

class SeedError extends Error {}

function required(name) {
  const value = process.env[name];
  if (!value) throw new SeedError(`${name} is required`);
  return value;
}

// A stable UUID v8 leaves the same fixture IDs on every run of a namespace.
function fixtureId(email, kind) {
  const hash = createHash("sha256")
    .update(`rolecue/nfr1/${email}/${kind}`)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function seedCandidate(db, crypto, level, email, password) {
  const userId = fixtureId(email, "user");
  const accountId = fixtureId(email, "credential");
  const jdId = fixtureId(email, "jd");
  const profileId = fixtureId(email, "profile");
  const interviewId = fixtureId(email, "interview");
  const questionId = fixtureId(email, "question");
  const turnId = fixtureId(email, "turn");

  await db.query(
    `INSERT INTO public.users (id, name, email, role, email_verified, onboarding_status, two_factor_enabled)
     VALUES ($1, 'NFR Benchmark Candidate', $2, 'candidate', true, 'completed', false)
     ON CONFLICT (id) DO NOTHING`,
    [userId, email],
  );
  const { rowCount: userMatches } = await db.query(
    `SELECT 1 FROM public.users
     WHERE id = $1 AND email = $2 AND role = 'candidate' AND email_verified
       AND onboarding_status = 'completed' AND NOT coalesce(is_locked, false)
       AND NOT coalesce(two_factor_enabled, false)`,
    [userId, email],
  );
  if (userMatches !== 1)
    throw new SeedError("An existing fixture account has incompatible state");

  const { rows: credentials } = await db.query(
    `SELECT id, account_id, password FROM public.accounts
     WHERE user_id = $1 AND provider_id = 'credential'`,
    [userId],
  );
  if (credentials.length === 0) {
    await db.query(
      `INSERT INTO public.accounts (id, account_id, provider_id, user_id, password, updated_at)
       VALUES ($1, $2::uuid::text, 'credential', $2, $3, CURRENT_TIMESTAMP)`,
      [accountId, userId, await crypto.hashPassword(password)],
    );
  } else {
    const [credential] = credentials;
    if (
      credentials.length !== 1 ||
      credential.id !== accountId ||
      credential.account_id !== userId ||
      !credential.password ||
      !(await crypto.verifyPassword({ hash: credential.password, password }))
    ) {
      throw new SeedError(
        "An existing fixture credential does not match the seed configuration",
      );
    }
  }

  await db.query(
    `INSERT INTO public.job_descriptions (id, level_id) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
    [jdId, level],
  );
  await db.query(
    `INSERT INTO public.role_profiles (id, jd_id, candidate_id, title, status)
     VALUES ($1, $2, $3, 'NFR Practice Profile', 'confirmed') ON CONFLICT (id) DO NOTHING`,
    [profileId, jdId, userId],
  );
  await db.query(
    `INSERT INTO public.core_questions (id, jd_id, content)
     VALUES ($1, $2, 'How would you verify a small change?') ON CONFLICT (id) DO NOTHING`,
    [questionId, jdId],
  );
  await db.query(
    `INSERT INTO public.interviews
       (id, role_profile_id, type, score, feedback, started_at, completed_at, end_reason, evaluation_status)
     VALUES ($1, $2, 'practice', 78.25, 'Synthetic practice report for the NFR benchmark.',
             CURRENT_TIMESTAMP - interval '2 hours', CURRENT_TIMESTAMP - interval '1 hour', 'completed', 'completed')
     ON CONFLICT (id) DO NOTHING`,
    [interviewId, profileId],
  );
  await db.query(
    `INSERT INTO public.interview_questions (interview_id, position, core_question_id)
     VALUES ($1, 1, $2) ON CONFLICT (interview_id, position) DO NOTHING`,
    [interviewId, questionId],
  );
  await db.query(
    `INSERT INTO public.conversation_turns (id, interview_id, position, question, answer)
     VALUES ($1, $2, 1, 'How would you verify a small change?', 'I would test the expected behavior and its edge cases.')
     ON CONFLICT (id) DO NOTHING`,
    [turnId, interviewId],
  );
  const { rowCount: reportMatches } = await db.query(
    `SELECT 1 FROM public.interviews i JOIN public.role_profiles p ON p.id = i.role_profile_id
     WHERE i.id = $1 AND p.id = $2 AND p.candidate_id = $3 AND i.type = 'practice'
       AND i.completed_at IS NOT NULL AND i.evaluation_status = 'completed' AND i.score IS NOT NULL`,
    [interviewId, profileId, userId],
  );
  if (reportMatches !== 1)
    throw new SeedError(
      "An existing fixture interview has no completed Candidate report",
    );
  return { email, password, interviewId };
}

async function main() {
  const databaseURL = required("DATABASE_URL");
  const password = required("NFR_SEED_PASSWORD");
  const namespace = required("NFR_SEED_NAMESPACE");
  const domain = required("NFR_SEED_EMAIL_DOMAIN");
  if (password.length < 12 || password.length > 128)
    throw new SeedError("Use a password of 12 to 128 characters");
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(namespace))
    throw new SeedError(
      "Use a lowercase seed namespace of at most 32 characters",
    );
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain))
    throw new SeedError("Set a valid lowercase fixture email domain");

  const output = resolve(
    process.env.ACCOUNTS_FILE ??
      fileURLToPath(new URL("./.nfr-accounts.json", import.meta.url)),
  );
  const passwordCrypto = await import(
    authRequire.resolve("better-auth/crypto")
  );
  const { Client } = authRequire("pg");
  const db = new Client({
    connectionString: databaseURL,
    connectionTimeoutMillis: 5000,
  });
  const accounts = [];
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `rolecue/nfr1/${namespace}@${domain}`,
    ]);
    const {
      rows: [level],
    } = await db.query(
      "SELECT id FROM public.levels ORDER BY name, id LIMIT 1",
    );
    if (!level)
      throw new SeedError("The migrated database must have a seniority level");
    for (let index = 1; index <= 20; index++) {
      const email = `nfr-${namespace}-${String(index).padStart(2, "0")}@${domain}`;
      accounts.push(
        await seedCandidate(db, passwordCrypto, level.id, email, password),
      );
    }
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    await db.end();
  }

  const temporary = `${output}.${randomUUID()}`;
  try {
    await writeFile(temporary, `${JSON.stringify(accounts, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporary, output);
  } finally {
    await unlink(temporary).catch((err) => {
      if (err.code !== "ENOENT") throw err;
    });
  }
  console.log(
    `N-1/N-2 seed: ${accounts.length} verified Candidates with completed practice reports`,
  );
}

await main().catch((err) => {
  const diagnosis =
    err instanceof SeedError
      ? err.message
      : `operation failed (${err.code ?? "no error code"})`;
  console.error(`N-1/N-2 seed: ${diagnosis}`);
  process.exitCode = 1;
});

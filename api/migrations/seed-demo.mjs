#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { SeedError, id, required, identifier, insertRows } from "./seed-demo/core.mjs";
import { identities, userRow } from "./seed-demo/accounts.mjs";
import { buildFixtures } from "./seed-demo/fixtures.mjs";
import { prepareMedia } from "./seed-demo/media.mjs";

// Insert order: every table after the tables its foreign keys point to.
const seedTables = [
  "users",
  "accounts",
  "user_configs",
  "account_entitlement_overrides",
  "plan_entitlements",
  "ai_free_quotas",
  "bank_field_definitions",
  "wallets",
  "inventories",
  "voices",
  "avatar_assets",
  "avatars",
  "avatar_listings",
  "coin_packages",
  "transactions",
  "admin_audit_logs",
  "business_settings",
  "rubrics",
  "rubric_criteria",
  "reusable_questions",
  "reusable_question_links",
  "bank_options",
  "interview_behavior_guidelines",
  "job_descriptions",
  "requirements",
  "role_profiles",
  "candidate_goals",
  "roadmaps",
  "roadmap_items",
  "core_questions",
  "job_postings",
  "posting_moderation_decisions",
  "recruiter_goals",
  "recruiter_documents",
  "recruiter_document_passages",
  "job_posting_documents",
  "metrics_percentage",
  "applications",
  "application_ai_advice",
  "interview_setups",
  "interviews",
  "interview_questions",
  "conversation_turns",
  "turn_telemetry",
  "interview_clarifications",
  "interview_reverse_exchanges",
  "interview_criterion_scores",
  "score_details",
  "roadmap_assessments",
  "recruiter_access_audit",
  "application_video_analyses",
  "recruiter_grade_bands",
  "quota_requests",
  "bank_limit_requests",
  "bank_capacity_purchases",
  "ai_fx_rates",
  "ai_cost_thresholds",
  "ai_usage_calls",
  "ai_usage_meters",
  "ai_cost_alerts",
  "ai_reconciliations",
  "ai_reprice_runs",
  "llm_usage",
];
const migrationTables = new Set([
  "schema_migrations",
  "levels",
  "metrics",
  "rubrics",
  "rubric_criteria",
  // Auth throttling counters: written by any request to auth, even on a database nobody has signed up to.
  "rate_limits",
  // Rows later migrations insert themselves (prices, free quotas, taxonomy, frameworks, plan limits).
  "ai_price_rates",
  "ai_free_quotas",
  "question_topics",
  "classification_frameworks",
  "classification_framework_chunks",
  "entitlement_definitions",
  "plan_entitlements",
]);

async function assertEmptyDatabase(db) {
  const { rows } = await db.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  for (const { tablename } of rows) {
    if (migrationTables.has(tablename)) continue;
    const { rowCount } = await db.query(
      `SELECT 1 FROM public.${identifier(tablename)} LIMIT 1`,
    );
    if (rowCount)
      throw new SeedError(
        `Database already contains data in ${tablename}. Seed requires a freshly migrated database.`,
      );
  }
  const { rowCount } = await db.query(
    "SELECT 1 FROM public.rubrics WHERE scope <> 'system' LIMIT 1",
  );
  if (rowCount) throw new SeedError("Database already contains user rubrics.");
}

async function alreadySeeded(db, verifyPassword, password) {
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.role, a.password
       FROM public.users u LEFT JOIN public.accounts a
         ON a.user_id = u.id AND a.account_id = u.id::text AND a.provider_id = 'credential'
      ORDER BY u.email LIMIT $1`,
    [identities.length + 1],
  );
  if (!rows.length) return false;
  const expected = new Map(identities.map((user) => [user.id, user]));
  if (
    rows.length !== identities.length ||
    new Set(rows.map(({ id }) => id)).size !== identities.length ||
    rows.some(
      (row) =>
        expected.get(row.id)?.email !== row.email ||
        expected.get(row.id)?.role !== row.role,
    )
  ) {
    throw new SeedError(
      "Database contains accounts outside the complete demo seed. Use a freshly migrated database.",
    );
  }
  for (const row of rows) {
    if (
      !row.password ||
      !(await verifyPassword({ hash: row.password, password }))
    ) {
      throw new SeedError(
        "A demo account credential has changed. Reset the database to restore the demo credentials.",
      );
    }
  }
  return true;
}

async function seed() {
  const connectionString = required("SEED_DATABASE_URL");
  const password = required("ROLECUE_DEMO_PASSWORD");
  if (password.length < 8 || password.length > 128) {
    throw new SeedError(
      "ROLECUE_DEMO_PASSWORD must have 8–128 characters, matching RoleCue Auth.",
    );
  }

  const localAuth = new URL("../../auth/package.json", import.meta.url);
  const requireAuth = createRequire(
    existsSync(localAuth) ? localAuth : import.meta.url,
  );
  const { Client } = requireAuth("pg");
  const { hashPassword, verifyPassword } = await import(
    // A bare Windows path is not a URL, and import() refuses it.
    pathToFileURL(requireAuth.resolve("better-auth/crypto")).href
  );
  const db = new Client({ connectionString, connectionTimeoutMillis: 10_000 });
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('rolecue/seed-demo', 0))",
    );
    const {
      rows: [migration],
    } = await db.query("SELECT version, dirty FROM public.schema_migrations");
    if (!migration || migration.dirty || Number(migration.version) < 102) {
      throw new SeedError(
        "Apply the RoleCue database migrations before seeding.",
      );
    }
    if (await alreadySeeded(db, verifyPassword, password)) {
      await db.query("COMMIT");
      console.log(
        "RoleCue demo accounts are already seeded. Database left as-is.",
      );
      return;
    }
    await assertEmptyDatabase(db);

    const now = process.env.SEED_NOW ? new Date(process.env.SEED_NOW) : new Date();
    const records = Object.fromEntries(seedTables.map((table) => [table, []]));
    const add = (table, row) => {
      if (!records[table]) throw new SeedError(`${table} is not in the seed table order.`);
      records[table].push(row);
    };
    for (const [index, user] of identities.entries()) {
      const row = userRow(user, index, now);
      add("users", row);
      add("accounts", {
        id: id("credential", user.id),
        user_id: user.id,
        account_id: user.id,
        provider_id: "credential",
        password: await hashPassword(password),
        created_at: row.created_at,
        updated_at: row.created_at,
      });
    }
    await buildFixtures(db, add, now, records);
    for (const [table, rows] of Object.entries(records)) {
      await insertRows(db, table, rows);
    }
    await db.query(readFileSync(new URL("./seed-demo/qbank2.sql", import.meta.url), "utf8"));
    await db.query("COMMIT");
    console.log(
      "RoleCue demo data committed.",
      Object.fromEntries(
        Object.entries(records)
          .filter(([, rows]) => rows.length)
          .map(([table, rows]) => [table, rows.length]),
      ),
    );
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}

const [command, target, ...extra] = process.argv.slice(2);
try {
  if (command === "seed" && !target) {
    await seed();
  } else if (
    ["check-media", "prepare-media"].includes(command) &&
    target &&
    !extra.length
  ) {
    await prepareMedia(target, command === "prepare-media");
  } else {
    throw new SeedError(
      "Usage: bun api/migrations/seed-demo.mjs seed | {check-media,prepare-media} {bizfly,aws,s3-compatible}",
    );
  }
} catch (error) {
  // Connection strings, signed URLs and database diagnostics can contain secrets.
  const failure =
    error instanceof SeedError
      ? error.message
      : `Operation failed (${error.code ?? error.name}).`;
  console.error(`RoleCue demo seed: ${failure}`);
  process.exitCode = 1;
}

#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const names = [
  ["bao", "Nguyễn Quốc Bảo"],
  ["nam", "Đặng Hoài Nam"],
  ["khang", "Trần Minh Khang"],
  ["anh", "Phạm Khánh Anh"],
  ["trong", "Lê Đức Trọng"],
];
const roles = ["admin", "recruiter", "candidate"];
const users = Object.fromEntries(
  roles.map((role) => [
    role,
    names.map(([handle, name]) => ({
      id: id("user", role, handle),
      name,
      email: `${handle}.${role}@gmail.com`,
      role,
    })),
  ]),
);
const identities = Object.values(users).flat();
const seedTables = [
  "users",
  "accounts",
  "wallets",
  "inventories",
  "voices",
  "avatar_assets",
  "avatars",
  "avatar_listings",
  "coin_packages",
  "transactions",
  "rubrics",
  "rubric_criteria",
  "reusable_questions",
  "interview_behavior_guidelines",
  "job_descriptions",
  "requirements",
  "role_profiles",
  "roadmaps",
  "roadmap_items",
  "core_questions",
  "job_postings",
  "metrics_percentage",
  "applications",
  "interview_setups",
  "interviews",
  "interview_questions",
  "conversation_turns",
  "interview_criterion_scores",
  "score_details",
  "roadmap_assessments",
  "recruiter_access_audit",
];
const migrationTables = new Set([
  "schema_migrations",
  "levels",
  "metrics",
  "rubrics",
  "rubric_criteria",
  // Rows later migrations insert themselves (prices, free quotas, taxonomy, frameworks, plan limits).
  "ai_price_rates",
  "ai_free_quotas",
  "question_topics",
  "classification_frameworks",
  "classification_framework_chunks",
  "entitlement_definitions",
  "plan_entitlements",
]);

class SeedError extends Error {}

// Generate the same independent UUIDs after each reset, including media keys.
function id(...parts) {
  const hash = createHash("sha256")
    .update(["rolecue", "demo", ...parts].join("/"))
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function required(key) {
  const value = process.env[key];
  if (!value) throw new SeedError(`${key} is required.`);
  return value;
}

function identifier(name) {
  return `"${name.replaceAll('"', '""')}"`;
}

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
      ORDER BY u.email LIMIT 16`,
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

async function insertRows(db, table, rows) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  for (let offset = 0; offset < rows.length; offset += 200) {
    const values = [];
    const tuples = rows.slice(offset, offset + 200).map((row) => {
      const placeholders = columns.map((column) => {
        values.push(row[column]);
        return `$${values.length}`;
      });
      return `(${placeholders.join(", ")})`;
    });
    try {
      await db.query(
        `INSERT INTO public.${identifier(table)} (${columns.map(identifier).join(", ")}) VALUES ${tuples.join(", ")}`,
        values,
      );
    } catch (error) {
      throw new SeedError(
        `Could not insert demo rows into ${table} (${error.code ?? error.name}).`,
      );
    }
  }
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
    requireAuth.resolve("better-auth/crypto")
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
    if (!migration || migration.dirty || Number(migration.version) < 46) {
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

    const now = new Date();
    const records = Object.fromEntries(seedTables.map((table) => [table, []]));
    const add = (table, row) => records[table].push(row);
    for (const [index, user] of identities.entries()) {
      const created = new Date(now.getTime() - (95 - index) * 86_400_000);
      add("users", {
        ...user,
        email_verified: true,
        onboarding_status: "completed",
        company_name:
          user.role === "recruiter" ? companies[index % names.length] : null,
        company_website:
          user.role === "recruiter" ? "https://example.com" : null,
        created_at: created,
        updated_at: created,
      });
      add("accounts", {
        id: id("credential", user.id),
        user_id: user.id,
        account_id: user.id,
        provider_id: "credential",
        password: await hashPassword(password),
        created_at: created,
        updated_at: created,
      });
    }
    await buildFixtures(db, add, now);
    for (const [table, rows] of Object.entries(records)) {
      await insertRows(db, table, rows);
    }
    await db.query(readFileSync(new URL("./seed-qbank2.sql", import.meta.url), "utf8"));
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

const companies = [
  "Lotus Systems",
  "Mekong Labs",
  "Saigon Product Studio",
  "Lantern Digital",
  "Delta Cloud",
];
const workspaces = [...users.candidate, ...users.recruiter];
const hour = 3_600_000;
const day = 24 * hour;
const mediaPrefix = "rolecue-demo/v1";
const avatarCounts = [3, 3, 2, 1, 0, 3, 2, 2, 2, 0];

// Originals in Bizfly: selected from the bucket after checking each GLB's VRM extension.
const models = [
  ["Mia", "3bad678c-dba3-4670-8022-35766b060559", "26322"],
  ["Nam", "ae65b36c-2059-4c49-b702-4d2c0b51641d", "28950"],
  ["Hạ", "c5365f1b-b28f-48fc-8770-81df21b11878", "27540"],
  ["Nam Studio", "f8bb3714-d6ec-4c99-bc39-771ae188c771", "28950"],
  ["Minh", "e5f14941-3e69-4746-af62-2dfc47727910", "27540"],
];
const previewSamples = {
  26322: "previews/056ef56c-a853-551e-bbe7-1b9a6d931a1c.webp",
  28950: "previews/10c20941-a0ec-57c3-9e0d-81e84a86ab1f.webp",
  27540: "previews/2c7c642c-7a60-5b3e-abcd-354078d7a029.webp",
};
const avatarDesigns = [
  "A patient mentor who asks one practical follow-up at a time.",
  "A technical interviewer who asks for a concrete example and trade-offs.",
  "A friendly hiring manager who keeps questions concise.",
  "A formal reviewer who asks how you would verify your assumptions.",
  "A direct panel interviewer who challenges under-specified answers.",
];
const listingSpecs = [
  [0, "active", "Mia · Calm technical mentor", 9],
  [1, "pending", "Nam · Architecture reviewer", 12],
  [2, "rejected", "Hạ · Friendly interview coach", 8],
  [5, "draft", "Mia · Practical hiring manager", 11],
  [6, "delisted", "Nam · Systems interviewer", 15],
  [7, "suspended", "Hạ · Panel interview host", 10],
  [8, "active", "Nam Studio · Product engineering lead", 14],
  [3, "active", "Nam Studio · Direct senior reviewer", 16],
];
// English voices only: the interview speaks English, and a Vietnamese voice reading English sounds
// wrong. The setups and postings below take voices[0..3], so keep at least four entries.
const voices = [
  ["Jenny", "en-US-JennyNeural", "en-US", "Female", true],
  ["Guy", "en-US-GuyNeural", "en-US", "Male", true],
  ["Sonia", "en-GB-SoniaNeural", "en-GB", "Female", true],
  ["Ryan", "en-GB-RyanNeural", "en-GB", "Male", true],
].map(([name, providerId, locale, gender, isActive]) => ({
  id: id("voice", providerId),
  name,
  provider: "azure",
  provider_voice_id: providerId,
  locale,
  gender,
  is_active: isActive,
}));
const packages = [
  ["Starter", 20, 19000, true],
  ["Practice", 65, 59000, true],
  ["Team", 180, 149000, true],
  ["Studio", 420, 299000, true],
  ["Campus Pilot", 100, 89000, false],
];

function ownAvatar(owner, index = 0) {
  return {
    id: id("avatar", owner.id, index),
    asset: id("asset", owner.id, index),
    inventory: id("inventory", owner.id),
    owner,
    model: (workspaces.indexOf(owner) + index) % models.length,
  };
}

function demoModelKey(asset) {
  return `${mediaPrefix}/models/${asset}.vrm`;
}

function avatarFixtures(add, transaction, time) {
  for (const voice of voices) add("voices", voice);
  for (const [i, owner] of workspaces.entries()) {
    const capacity = i === 0 ? 5 : 3;
    add("inventories", {
      id: id("inventory", owner.id),
      user_id: owner.id,
      slot: capacity,
    });
    if (capacity > 3) {
      transaction(
        `avatar-slots/${owner.id}`,
        owner.id,
        "system",
        capacity - 3,
        "Purchase avatar slots",
        time(-7 * day),
      );
    }
    for (let index = 0; index < avatarCounts[i]; index++) {
      const avatar = ownAvatar(owner, index);
      const at = time(-(14 - index) * day);
      add("avatar_assets", {
        id: avatar.asset,
        created_by: owner.id,
        model_path: demoModelKey(avatar.asset),
        status: i === 7 && index === 0 ? "blocked" : "ready",
        created_at: at,
        updated_at: at,
      });
      add("avatars", {
        id: avatar.id,
        inventory_id: avatar.inventory,
        asset_id: avatar.asset,
        name: models[avatar.model][0],
        personality: avatarDesigns[avatar.model],
        created_at: at,
        updated_at: at,
      });
    }
  }
  for (const [ownerIndex, status, title, price] of listingSpecs) {
    const owner = workspaces[ownerIndex];
    const avatar = ownAvatar(owner);
    const listingId = id("listing", avatar.asset);
    const reviewed = !["draft", "pending"].includes(status);
    add("avatar_listings", {
      id: listingId,
      seller_id: owner.id,
      asset_id: avatar.asset,
      title,
      description:
        "RoleCue course demo listing. " + avatarDesigns[avatar.model],
      default_personality: avatarDesigns[avatar.model],
      price_coins: price,
      status,
      rights_note:
        "Classroom demonstration using an existing RoleCue VRM. Source attribution and embedded terms retained.",
      reviewed_by: reviewed ? users.admin[ownerIndex % names.length].id : null,
      reviewed_at: reviewed ? time(-8 * day) : null,
      review_note:
        status === "rejected"
          ? "Add a clearer usage description before resubmitting."
          : status === "suspended"
            ? "Temporarily hidden while the preview is reviewed."
            : null,
      created_at: time(-10 * day),
      updated_at: reviewed ? time(-8 * day) : time(-10 * day),
    });
    if (ownerIndex === 8) {
      const buyer = users.candidate[0];
      add("avatars", {
        id: id("avatar-purchase", buyer.id, avatar.asset),
        inventory_id: id("inventory", buyer.id),
        asset_id: avatar.asset,
        name: title,
        personality: avatarDesigns[avatar.model],
        created_at: time(-5 * day),
        updated_at: time(-5 * day),
      });
      transaction(
        "marketplace-purchase",
        buyer.id,
        owner.id,
        price,
        `Marketplace avatar: ${title}`,
        time(-5 * day),
        { idempotency: `mkt1:${listingId}:${price}:rolecue-demo-purchase` },
      );
    }
  }
}

function billingFixtures(add, transaction, time) {
  for (const [name, coins, vnd, active] of packages) {
    add("coin_packages", {
      id: id("coin-package", name),
      name,
      price: vnd,
      amount: coins,
      currency: "VND",
      description: `${coins} coins for RoleCue interviews and avatar features.`,
      is_active: active,
    });
  }
  let orderCode = 8800490000;
  for (const [i, owner] of workspaces.entries()) {
    if (owner === users.candidate[4]) continue;
    const outcomes = [
      "success",
      "success",
      "success",
      "success",
      "failed",
      "cancelled",
      "pending",
    ];
    for (const [order, status] of outcomes.entries()) {
      const [name, coins, vnd] =
        packages[order < 4 ? ((i + order) % 3) + 1 : order % 3];
      transaction(
        `topup/${owner.id}/${order}`,
        "system",
        owner.id,
        coins,
        `Deposit: ${name} (${vnd} VND)`,
        time(-(41 - order * 6 + (i % 3)) * day),
        {
          currency: "VND",
          status,
          orderCode: String(++orderCode),
        },
      );
    }
  }
}

async function buildFixtures(db, add, now) {
  const time = (offset) => new Date(now.getTime() + offset);
  const balances = new Map(workspaces.map((user) => [user.id, 0]));
  const transaction = (key, from, to, amount, description, at, extra = {}) => {
    const {
      status = "success",
      currency = "COIN",
      orderCode = null,
      idempotency = null,
    } = extra;
    add("transactions", {
      id: id("transaction", key),
      amount,
      from,
      to,
      description,
      currency,
      status,
      payos_order_code: orderCode,
      idempotency_key: idempotency,
      created_at: at,
    });
    if (status !== "success") return;
    if (balances.has(from)) balances.set(from, balances.get(from) - amount);
    if (balances.has(to)) balances.set(to, balances.get(to) + amount);
  };
  billingFixtures(add, transaction, time);
  avatarFixtures(add, transaction, time);
  await interviewFixtures(db, add, transaction, time);
  for (const [userId, balance] of balances) {
    if (balance < 0) throw new SeedError("A demo wallet is overdrawn.");
    add("wallets", { id: id("wallet", userId), user_id: userId, balance });
  }
}

const tracks = [
  {
    title: "Backend Engineer",
    tool: "Go",
    topics: [
      [
        "Database transactions",
        "PostgreSQL",
        "Use a transaction and enforce the invariant with a database constraint.",
      ],
      [
        "HTTP API design",
        "HTTP",
        "Define retry semantics, validate inputs, and test the error contract.",
      ],
      [
        "Concurrent workers",
        "Go",
        "Bound concurrency, propagate cancellation, and handle retries idempotently.",
      ],
      [
        "Observability",
        "OpenTelemetry",
        "Use request IDs and latency metrics to isolate a failing dependency.",
      ],
    ],
  },
  {
    title: "Frontend Engineer",
    tool: "TypeScript",
    topics: [
      [
        "Accessible interfaces",
        "React",
        "Use semantic controls, manage focus, and verify keyboard interaction.",
      ],
      [
        "Client-side data fetching",
        "TanStack Query",
        "Choose stable query keys and handle stale and failed requests.",
      ],
      [
        "Browser performance",
        "TypeScript",
        "Measure the interaction before changing bundle or rendering costs.",
      ],
      [
        "Frontend testing",
        "Playwright",
        "Exercise a real user path and assert visible, accessible outcomes.",
      ],
    ],
  },
  {
    title: "Platform Engineer",
    tool: "Terraform",
    topics: [
      [
        "Container rollout",
        "Docker",
        "Use readiness checks, a staged rollout, and a defined rollback threshold.",
      ],
      [
        "Infrastructure changes",
        "Terraform",
        "Review the plan for replacement and separate infrastructure state by environment.",
      ],
      [
        "Production incidents",
        "CloudWatch",
        "Start with a timeline, measure the impact, and compare it with the last deploy.",
      ],
      [
        "Service reliability",
        "PostgreSQL",
        "Validate backup restoration and check latency against the service objective.",
      ],
    ],
  },
  {
    title: "QA Automation Engineer",
    tool: "Playwright",
    topics: [
      [
        "Regression testing",
        "Playwright",
        "Choose representative boundaries and isolate test data per run.",
      ],
      [
        "API contract testing",
        "HTTP",
        "Verify status, schema, and forbidden transitions independently.",
      ],
      [
        "Test data design",
        "PostgreSQL",
        "Create deterministic fixtures with ownership, timestamps, and replay coverage.",
      ],
      [
        "Release verification",
        "GitHub Actions",
        "Separate rollout gates from functional checks and retain failure artifacts.",
      ],
    ],
  },
];
const questionPrompts = [
  (topic) =>
    `How would you explain ${topic} to a new teammate using a concrete example?`,
  (topic) =>
    `Which trade-off would you consider first when designing for ${topic}?`,
  (topic) =>
    `A change involving ${topic} fails intermittently. How would you isolate the cause?`,
  (topic) =>
    `Describe a situation where ${topic} mattered. What did you measure and change?`,
  (topic) => `What test would you add for ${topic} before shipping a change?`,
];
const recruiterQuestionPrompts = [
  ...questionPrompts,
  (topic) => `Which metric would show that a change to ${topic} succeeded?`,
  (topic) => `How would you roll back a change involving ${topic} safely?`,
  (topic) =>
    `What assumption about ${topic} would you validate with a prototype?`,
  (topic) =>
    `How would you investigate an increase in error rate involving ${topic}?`,
  (topic) =>
    `What edge case for ${topic} would you discuss in a design review?`,
  (topic) => `What would you document about ${topic} for the next engineer?`,
  (topic) =>
    `How would you keep a change involving ${topic} safe during a phased rollout?`,
  (topic) =>
    `What would make you reconsider your initial approach to ${topic}?`,
];
const recruitmentBankSize = 50;

const levelsForDemo = ["junior", "mid", "senior", "intern", "lead"];
const locations = ["Hồ Chí Minh", "Hà Nội", "Đà Nẵng", "Remote"];
const environments = ["office", "cafe", "balcony", "office-3d"];

function jdFixture(add, reference, track, level, rich, hasPdf = false) {
  const jdId = id("jd", reference);
  add("job_descriptions", {
    id: jdId,
    level_id: level,
    content_path: hasPdf ? jdKey(jdId) : null,
    raw_text: `${track.title}\nBuild and verify features with ${track.tool}.\n${track.topics.map(([topic, tool]) => `- ${topic} using ${tool}`).join("\n")}`,
    refinement_note: rich
      ? "Prioritize practical examples, verification steps and trade-offs."
      : null,
  });
  if (rich) {
    for (const [index, [topic, tool]] of track.topics.entries()) {
      add("requirements", {
        id: id("requirement", jdId, index),
        jd_id: jdId,
        target: "technology",
        name: tool,
        type: index < 2 ? "required" : "preferred",
        kind: "technology",
        category: "technology",
        evidence_text: `${topic} using ${tool}`,
      });
    }
  }
  return jdId;
}

function questionBank(add, jdId, track, rubrics, topics = null) {
  const prompts = topics ? questionPrompts : recruiterQuestionPrompts;
  return track.topics.flatMap(([topic, , expectedAnswer], topicIndex) =>
    prompts
      .slice(
        0,
        topics
          ? prompts.length
          : recruitmentBankSize - topicIndex * prompts.length,
      )
      .map((prompt, index) => {
        const rubric = rubrics[index % rubrics.length];
        const question = {
          id: id("question", jdId, topicIndex, index),
          jd_id: jdId,
          content: prompt(topic.toLowerCase()),
          expected_answer: expectedAnswer,
          rubric_id: rubric.id,
          roadmap_item_id: topics?.[topicIndex] ?? null,
        };
        add("core_questions", question);
        return { ...question, criteria: rubric.criteria };
      }),
  );
}

function recruiterRubric(add, owner, metrics, time) {
  const rubricId = id("rubric", owner.id);
  add("rubrics", {
    id: rubricId,
    owner_id: owner.id,
    scope: "recruiter",
    name: "Technical interview debrief",
    description: "Assess concrete examples, reasoning and clear explanations.",
    question_type: "structured_debrief",
    is_active: true,
    created_at: time(-16 * day),
    updated_at: time(-16 * day),
  });
  const criteria = metrics.map((metric, index) => {
    const criterion = {
      id: id("criterion", rubricId, index),
      rubric_id: rubricId,
      metric_id: metric.id,
      name: metric.name,
      max_points: 5,
      position: index + 1,
      scoring_guide:
        "0 = no relevant answer; 1–2 = incomplete explanation; 3 = credible approach; 4 = well supported; 5 = complete with evidence and trade-offs.",
    };
    add("rubric_criteria", criterion);
    return criterion;
  });
  const archived = id("archived-rubric", owner.id);
  add("rubrics", {
    id: archived,
    owner_id: owner.id,
    scope: "recruiter",
    name: "Campus pilot scorecard",
    description: "Historical campus pilot template.",
    question_type: "campus_pilot",
    is_active: false,
    created_at: time(-19 * day),
    updated_at: time(-9 * day),
  });
  add("rubric_criteria", {
    ...criteria[0],
    id: id("criterion", archived, 0),
    rubric_id: archived,
  });
  return { id: rubricId, criteria };
}

function recordKey(interviewId) {
  return `${mediaPrefix}/recordings/${interviewId}.webm`;
}

function cvKey(applicationId) {
  return `${mediaPrefix}/cv/${applicationId}.pdf`;
}

function jdKey(jdId) {
  return `${mediaPrefix}/jd/${jdId}.pdf`;
}

function appendInterview(add, data) {
  const {
    interviewId,
    reference,
    avatar,
    voice,
    guideline,
    started,
    bank,
    weights,
    outcome = "complete",
    grade = "strong",
    recordStatus = "none",
    focus = null,
  } = data;
  const isPractice = data.type === "practice";
  const finished = new Date(started.getTime() + 22 * 60_000);
  const metricGrades = new Map(
    weights.map(({ id }) => [id, { earned: 0, total: 0, questions: 0 }]),
  );
  for (const [index, question] of bank.entries()) {
    const position = index + 1;
    const asked = new Date(started.getTime() + position * 90_000);
    const answered = new Date(asked.getTime() + 55_000);
    const hasAnswer =
      outcome !== "withheld" &&
      !(outcome === "partial" && index === bank.length - 1);
    const turnPosition = index + (outcome !== "withheld" && index > 0 ? 2 : 1);
    const gradable = hasAnswer && ["complete", "partial"].includes(outcome);
    let earned = 0;
    let total = 0;
    const answer =
      grade === "strong"
        ? question.expected_answer
        : "I would reproduce the issue in a small example before choosing an approach.";
    const gradedMetrics = new Set();
    for (const criterion of gradable ? question.criteria : []) {
      const max = criterion.max_points;
      const points =
        grade === "strong"
          ? max - Number(max >= 4 && index % 3 === 1)
          : Math.floor(max * 0.7);
      const metric = metricGrades.get(criterion.metric_id);
      if (metric) {
        metric.earned += points;
        metric.total += criterion.max_points;
        gradedMetrics.add(criterion.metric_id);
      }
      earned += points;
      total += criterion.max_points;
      add("interview_criterion_scores", {
        interview_id: interviewId,
        question_position: position,
        rubric_criterion_id: criterion.id,
        points,
        evidence: points ? answer : null,
        evidence_turn_position: points ? turnPosition : null,
        feedback:
          grade === "strong"
            ? "Concrete and directly relevant."
            : "Explain how you would verify the result.",
      });
    }
    for (const metric of gradedMetrics) metricGrades.get(metric).questions++;
    add("interview_questions", {
      interview_id: interviewId,
      position,
      core_question_id: question.id,
      spoken_text: question.content,
      asked_at: asked,
      score: total ? (100 * earned) / total : null,
    });
    add("conversation_turns", {
      id: id("turn", interviewId, turnPosition),
      interview_id: interviewId,
      position: turnPosition,
      kind: "core",
      question: question.content,
      answer: hasAnswer ? answer : null,
      asked_at: asked,
      answered_at: hasAnswer ? answered : null,
      feedback: gradable
        ? "Give one concrete observation and explain what it rules out."
        : null,
    });
    if (hasAnswer && index === 0) {
      add("conversation_turns", {
        id: id("turn", interviewId, turnPosition + 1),
        interview_id: interviewId,
        position: turnPosition + 1,
        kind: "follow_up",
        question: "What would you verify before shipping that change?",
        answer:
          "I would run a focused regression test and check the relevant metric after rollout.",
        asked_at: new Date(answered.getTime() + 5_000),
        answered_at: new Date(answered.getTime() + 34_000),
        feedback: null,
      });
    }
    if (gradable && isPractice && question.roadmap_item_id) {
      add("roadmap_assessments", {
        id: id("assessment", interviewId, position),
        roadmap_item_id: question.roadmap_item_id,
        interview_id: interviewId,
        question_position: position,
        created_at: finished,
      });
    }
  }

  let weightedSum = 0;
  let sumOfWeights = 0;
  if (outcome === "complete" || outcome === "partial") {
    for (const metric of weights) {
      const grading = metricGrades.get(metric.id);
      const score = grading.total
        ? (100 * grading.earned) / grading.total
        : null;
      if (score !== null) {
        weightedSum += score * metric.weight;
        sumOfWeights += metric.weight;
      }
      add("score_details", {
        id: id("metric-score", interviewId, metric.id),
        interview_id: interviewId,
        metric_id: metric.id,
        score,
        weight: metric.weight,
        question_count: grading.questions,
        evidence: grading.total
          ? "Evidence from the scored responses and their examples."
          : null,
      });
    }
  }
  if (sumOfWeights && weights.some(({ id }) => !metricGrades.get(id).total)) {
    throw new SeedError(
      "A scored demo interview lacks coverage for a weighted metric.",
    );
  }
  const hasConsent = recordStatus !== "none";
  add("interviews", {
    id: interviewId,
    type: data.type,
    role_profile_id: isPractice ? reference : null,
    application_id: isPractice ? null : reference,
    avatar_id: avatar,
    voice_id: voice.id,
    provider_voice_id: voice.provider_voice_id,
    behavior_guideline_id: guideline,
    started_at: started,
    completed_at: finished,
    end_reason: ["withheld", "partial"].includes(outcome)
      ? "left"
      : "completed",
    evaluation_status: outcome === "failed" ? "failed" : "completed",
    feedback: sumOfWeights
      ? "Clear initial approach. Explain the success criterion and connect each example to the observed result."
      : null,
    score: sumOfWeights ? weightedSum / sumOfWeights : null,
    score_outcome: outcome === "failed" ? null : outcome,
    score_withheld_reason: outcome === "withheld" ? "no_answers" : null,
    evaluation_attempts: outcome === "failed" ? 3 : 1,
    record_status: recordStatus,
    record_path: recordStatus === "ready" ? recordKey(interviewId) : null,
    record_etag: recordStatus === "ready" ? recordingETag : null,
    recording_consent_version: hasConsent ? "demo-v1" : null,
    recording_consented_at: hasConsent ? started : null,
    focus_item_id: focus,
  });
}

function practiceFixtures(add, transaction, time, catalog) {
  const { levelId, practiceWeights, systemRubrics, guideline } = catalog;
  for (const [index, candidate] of users.candidate.slice(0, 4).entries()) {
    const track = tracks[index];
    const profileCases = [
      ["confirmed", "ready", track.title],
      [
        "confirmed",
        index % 2 === 0 ? "failed" : "pending",
        `${track.title} · alternate target`,
      ],
      ["review", "pending", `${track.title} · JD extraction review`],
      ["draft", "pending", `${track.title} · private draft`],
    ];
    for (const [
      profileIndex,
      [status, roadStatus, title],
    ] of profileCases.entries()) {
      const profileId = id("profile", candidate.id, profileIndex);
      const roadmapId = id("roadmap", profileId);
      const jd = jdFixture(
        add,
        profileId,
        track,
        levelId.get(levelsForDemo[index]),
        status !== "draft",
        profileIndex === 0,
      );
      const created = time(-(25 - profileIndex) * day);
      add("role_profiles", {
        id: profileId,
        jd_id: jd,
        candidate_id: candidate.id,
        title,
        status,
        created_at: created,
      });
      if (status !== "confirmed") continue;
      add("roadmaps", {
        id: roadmapId,
        role_profile_id: profileId,
        generation_status: roadStatus,
        created_at: created,
        updated_at: created,
      });
      if (roadStatus !== "ready") continue;
      const topics = track.topics.map(([topic, , explanation], topicIndex) => {
        const item = id("roadmap-item", roadmapId, topicIndex);
        add("roadmap_items", {
          id: item,
          roadmap_id: roadmapId,
          title: topic,
          description: explanation,
          position: topicIndex,
          created_at: created,
          updated_at: created,
        });
        return item;
      });
      const bank = questionBank(add, jd, track, systemRubrics, topics);
      const avatar = ownAvatar(candidate).id;
      const voice = voices[index];
      add("interview_setups", {
        id: id("setup", profileId),
        type: "practice",
        role_profile_id: profileId,
        application_id: null,
        avatar_id: avatar,
        voice_id: voice.id,
        environment: environments[index],
      });
      const practiceCases = [
        [0, "complete", "strong", 5],
        [1, "complete", index === 1 ? "strong" : "developing", 5],
        [2, "complete", "strong", index === 1 ? 5 : 3],
        [3, "complete", "strong", index === 1 ? 5 : 2],
        [1, "partial", index === 1 ? "strong" : "developing", 5],
        [3, "withheld", "developing", 3],
        [3, "failed", "developing", 3],
      ];
      for (const [
        sessionIndex,
        [topic, outcome, grade, count],
      ] of practiceCases.entries()) {
        const interviewId = id("practice", profileId, sessionIndex);
        const started = time(-(15 - sessionIndex) * day - index * hour);
        appendInterview(add, {
          interviewId,
          type: "practice",
          reference: profileId,
          avatar,
          voice,
          guideline,
          started,
          bank: bank.slice(topic * 5, topic * 5 + count),
          weights: practiceWeights,
          outcome,
          grade,
          focus: topics[topic],
        });
        transaction(
          `practice/${interviewId}`,
          candidate.id,
          "system",
          5,
          `Practice interview ${interviewId}`,
          started,
        );
      }
    }
  }
}

const postingCases = [
  { suffix: " · Draft bank", status: "pending", bank: false },
  { suffix: " · Ready to submit", status: "pending" },
  { suffix: " · Admin review", status: "pending", submitted: true },
  { suffix: " · Funding needed", status: "open", submitted: true },
  {
    suffix: " · Open applications",
    status: "open",
    slots: 8,
    submitted: true,
    cases: ["pending", "eligible", "interviewed", "screenRejected"],
  },
  { suffix: " · Newly published", status: "open", slots: 5, submitted: true },
  {
    suffix: " · Capacity full",
    status: "intake_closed",
    slots: 2,
    submitted: true,
    cases: ["interviewed", "interviewed", "screenRejected", "screenRejected"],
  },
  {
    suffix: " · Final decision",
    status: "intake_closed",
    slots: 6,
    submitted: true,
    cases: ["interviewed", "interviewed", "screenRejected", "expired"],
  },
  {
    suffix: " · Waiting for interview",
    status: "intake_closed",
    slots: 6,
    submitted: true,
    cases: ["eligible", "interviewed", "screenRejected", "expired"],
  },
  {
    suffix: " · Closed recruitment",
    status: "closed",
    slots: 7,
    submitted: true,
    cases: ["approved", "finalRejected", "screenRejected", "expired"],
  },
  {
    suffix: " · Needs revision",
    status: "rejected",
    rejection:
      "Clarify the seniority and align the required skills with the question bank.",
  },
];
const applicationStates = {
  pending: "pending",
  eligible: "interview_eligible",
  interviewed: "interviewed",
  approved: "approved",
  finalRejected: "rejected",
  screenRejected: "rejected",
  expired: "rejected",
};
const applicationReasons = {
  finalRejected:
    "Strong fundamentals. The panel needed a more detailed verification plan.",
  screenRejected:
    "The CV does not show the required experience for this posting.",
  expired: "The 24-hour interview window expired.",
};

function applicationFixtures(add, time, data) {
  const {
    posting,
    recruiter,
    index,
    postingIndex,
    specification,
    bank,
    guideline,
    avatar,
    voice,
    weights,
  } = data;
  let completedInterviews = 0;
  for (const [position, scenario] of (specification.cases ?? []).entries()) {
    const candidate = users.candidate[(position + index) % 4];
    const application = id("application", posting, candidate.id);
    const status = applicationStates[scenario];
    const hasInterview = ["interviewed", "approved", "finalRejected"].includes(
      scenario,
    );
    const hasDeadline =
      hasInterview || ["eligible", "expired"].includes(scenario);
    const deadlineAt =
      ["eligible", "pending"].includes(scenario) ||
      (scenario === "interviewed" && postingIndex !== 7)
        ? 18 * hour
        : -10 * hour;
    const decision = [
      "approved",
      "finalRejected",
      "screenRejected",
      "expired",
    ].includes(scenario);
    const joinedAt = time(-3 * day + position * hour);
    add("applications", {
      id: application,
      job_posting_id: posting,
      candidate_id: candidate.id,
      status,
      reject_reason: applicationReasons[scenario] ?? null,
      cv_path: cvKey(application),
      interview_deadline: hasDeadline ? time(deadlineAt) : null,
      created_at: joinedAt,
      updated_at: time(-4 * hour),
      decided_at: decision ? time(-4 * hour) : null,
    });
    if (scenario === "eligible") {
      add("interview_setups", {
        id: id("setup", application),
        type: "recruitment",
        role_profile_id: null,
        application_id: application,
        avatar_id: null,
        voice_id: null,
        environment: environments[index],
      });
    }
    if (!hasInterview) continue;
    completedInterviews++;
    const interviewId = id("recruitment", application);
    const recordStatus = recruitmentRecordStatus(postingIndex, position, index);
    const selection = bank.slice(position * 3, position * 3 + 8);
    appendInterview(add, {
      interviewId,
      type: "recruitment",
      reference: application,
      avatar,
      voice,
      guideline,
      started: time(
        (deadlineAt === 18 * hour ? -5 : -13) * hour - position * 32 * 60_000,
      ),
      bank: selection,
      weights,
      recordStatus,
      grade: position % 2 === 0 ? "strong" : "developing",
    });
    if (postingIndex === 7 || postingIndex === 9) {
      const action =
        recordStatus === "ready" && position === 0
          ? "recording_view"
          : "transcript_view";
      add("recruiter_access_audit", {
        id: id("access", interviewId, action),
        recruiter_id: recruiter.id,
        application_id: application,
        interview_id: interviewId,
        action,
        created_at: time(-3 * hour),
      });
    }
  }
  return completedInterviews;
}

function recruitmentRecordStatus(postingIndex, position, recruiterIndex) {
  if (postingIndex === 9 && position === 0) return "ready";
  if (postingIndex === 9 && position === 1) return "deleted";
  if (postingIndex === 7) return position === 0 ? "ready" : "failed";
  if (postingIndex === 4 && recruiterIndex % 2 === 0) return "ready";
  return "none";
}

function canonicalizeQuestion(raw) {
  let s = raw.toLowerCase().trim().replace(/\s+/g, " ");
  for (;;) {
    const prev = s;
    while (
      s.length >= 2 &&
      ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("'") && s.endsWith("'")))
    ) {
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/[?.!:;\s]+$/, "").trim();
    if (s === prev) break;
  }
  return s;
}

function normalizedQuestionHash(raw) {
  return createHash("sha256").update(canonicalizeQuestion(raw)).digest("hex");
}

function questionSearchTokens(raw) {
  const stop = new Set(
    `a an the and or but nor of in on at to for from by with without into onto over under
    about as than then so if else is are was were be been being am do does did done doing have has had having
    can could will would shall should may might must i you your yours we our they their them it its this that
    these those there here what which who whom whose how why when where while me my some any each every all
    both either neither not no yes vs versus between among use uses using used instead rather prefer
    explain describe describes difference differences different differ differs compare comparing tell walk
    through give example examples choose pick decide approach way ways situation situations scenario
    scenarios case cases would like good better best typical typically usually common commonly`
      .trim()
      .split(/\s+/),
  );
  const tokens = new Set();
  for (const word of raw.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!word || stop.has(word)) continue;
    tokens.add(word.slice(0, 6));
  }
  return [...tokens].sort();
}

const reusableBankTemplates = [
  ["How do goroutines and channels coordinate cancellation in Go services?", ["go", "concurrency"], "senior", "medium", "Propagate context.Context down call stacks, select on ctx.Done(), and close channels from the sender side to prevent leaks."],
  ["How does PostgreSQL MVCC handle concurrent reads and writes without read locks?", ["postgresql", "databases"], "senior", "hard", "Each tuple stores xmin/xmax transaction metadata so readers inspect consistent snapshots while writers append new row versions."],
  ["When should you choose a composite B-tree index over separate single-column indexes?", ["sql", "indexing"], "mid", "medium", "Use a composite index when queries filter by the leading prefix columns together; column order follows equality before range predicates."],
  ["How do you diagnose and fix an N+1 query bottleneck in a REST API?", ["backend", "performance"], "mid", "easy", "Inspect query logs or tracing spans, then replace per-row loops with batched IN/ANY queries or explicit joins."],
  ["What trade-offs come with optimistic concurrency control versus pessimistic row locking?", ["databases", "architecture"], "senior", "medium", "Optimistic locking avoids holding DB locks across network round trips but requires retry handling on stale token conflicts."],
  ["How do you design idempotent webhook handlers for third-party payment providers?", ["payments", "reliability"], "senior", "hard", "Verify HMAC signatures, persist a unique provider event key in the same transaction as the state change, and return 200 on replays."],
  ["Explain how React Server Components differ from Client Components in Next.js App Router.", ["react", "nextjs"], "mid", "medium", "Server Components execute only on the server with zero client bundle overhead, while Client Components hydrate for browser interactivity."],
  ["How do you prevent stale closures and race conditions in asynchronous React data fetching?", ["react", "typescript"], "mid", "medium", "Use TanStack Query with structured query keys or AbortController cleanup inside effects so outdated responses never overwrite fresh state."],
  ["What causes Cumulative Layout Shift (CLS) and how do you eliminate it?", ["frontend", "web performance"], "junior", "easy", "Reserve explicit width/height or aspect-ratio boxes for media and avoid injecting banners above already-painted content."],
  ["How does HTTP-only cookie authentication protect against XSS compared to localStorage tokens?", ["security", "auth"], "mid", "medium", "HttpOnly cookies cannot be read by JavaScript, reducing token exfiltration risk, though CSRF defenses like SameSite and Origin checks are required."],
  ["How do you safely handle untrusted user text passed into an LLM prompt?", ["ai", "security"], "senior", "hard", "Sanitize invisible characters, fence untrusted data separately from system instructions, and validate model outputs strictly on the server."],
  ["How would you structure rate limiting to protect expensive API endpoints from abuse?", ["backend", "security"], "mid", "medium", "Layer per-IP and per-user token-bucket limiters ahead of heavy work, and enforce separate daily quotas for metered external APIs."],
  ["What is the difference between L4 and L7 load balancing in production deployments?", ["infrastructure", "networking"], "mid", "easy", "L4 routes by IP/port TCP packets with minimal latency, while L7 inspects HTTP paths, headers, and cookies for smarter routing."],
  ["How do you design a zero-downtime PostgreSQL schema migration for a busy table?", ["postgresql", "devops"], "lead", "hard", "Use expand-and-contract steps: add nullable columns, backfill in batches, create indexes CONCURRENTLY, then enforce constraints NOT VALID and validate."],
  ["How do you prevent deadlocks when multiple transactions lock overlapping rows?", ["postgresql", "concurrency"], "lead", "hard", "Establish a global deterministic lock hierarchy across tables and order multi-row locks by primary key ID."],
  ["Compare cache-aside, write-through, and write-behind caching patterns.", ["caching", "system design"], "senior", "medium", "Cache-aside loads on miss with simple failure modes; write-through keeps cache warm synchronously; write-behind batches writes asynchronously."],
  ["How do you test React forms with accessible error states using Testing Library?", ["testing", "frontend"], "junior", "easy", "Query inputs by label and role, trigger validation via userEvent, and assert aria-invalid plus linked alert/error messages."],
  ["Explain the differences between TypeScript unknown, any, and never types.", ["typescript", "frontend"], "junior", "easy", "unknown forces runtime narrowing before use, any disables type checking, and never represents impossible values for exhaustive checks."],
  ["How does Go's escape analysis decide whether a variable lives on the stack or heap?", ["go", "performance"], "senior", "hard", "Values whose addresses outlive their stack frame or whose sizes are dynamic escape to the heap, increasing GC pressure."],
  ["How would you design a circuit breaker and retry policy for flaky upstream APIs?", ["reliability", "distributed systems"], "lead", "hard", "Apply bounded exponential backoff with jitter only on transient errors, and open the circuit when failure rates cross a threshold."],
  ["How do you ensure deterministic pagination when rows are being inserted or updated?", ["backend", "sql"], "mid", "medium", "Add a unique tie-breaker column such as id DESC to ORDER BY, or prefer keyset pagination for large mutable feeds."],
  ["What accessibility checks are mandatory for modal dialogs in web applications?", ["accessibility", "frontend"], "junior", "easy", "Trap keyboard focus inside the dialog, support Escape to close, set aria-modal and labelledby, and restore focus to the trigger on close."],
  ["How do you debug memory leaks in a long-running Node.js or Go service?", ["observability", "performance"], "senior", "medium", "Capture periodic heap profiles (pprof or V8 heap snapshots), compare retained object diffs, and inspect unbounded caches or leaked goroutines."],
  ["Explain C++ RAII and how smart pointers prevent resource leaks.", ["c++", "memory"], "mid", "medium", "RAII ties resource lifetime to object scope so destructors release handles deterministically; unique_ptr enforces single ownership."],
  ["How does garbage collection tuning differ between throughput and low-latency services?", ["runtime", "performance"], "lead", "hard", "Low-latency services minimize stop-the-world pause durations via concurrent marking and lower allocation rates, trading some CPU overhead."],
  ["How would you audit and minimize external API costs in an AI-assisted SaaS product?", ["architecture", "cost governance"], "lead", "medium", "Eliminate automatic background calls, reuse deterministic local logic where possible, cap request sizes, and meter per-user daily budgets."],
];

function reusableQuestionBankFixtures(add, recruiter, rubric, levelId, time) {
  const created = [];
  for (const [idx, [content, tags, level, difficulty, answer]] of reusableBankTemplates.entries()) {
    const qId = id("reusable-question", recruiter.id, idx);
    const isArchived = idx >= 24;
    const missingAnswer = idx === 22;
    const missingRubric = idx === 23;
    const row = {
      id: qId,
      owner_id: recruiter.id,
      source_type: idx % 3 === 0 ? "job_posting" : "manual",
      content,
      normalized_hash: normalizedQuestionHash(content),
      search_tokens: questionSearchTokens(content),
      tags,
      level_id: levelId.get(level) ?? null,
      difficulty,
      rubric_id: missingRubric ? null : rubric.id,
      expected_answer: missingAnswer ? null : answer,
      is_active: !isArchived,
      import_count: idx < 6 ? 1 : 0,
      last_imported_at: idx < 6 ? time(-2 * day) : null,
      created_at: time(-(20 - idx * 0.5) * day),
      updated_at: time(-(10 - idx * 0.2) * day),
    };
    add("reusable_questions", row);
    created.push(row);
  }
  return created;
}

function recruitmentFixtures(add, transaction, time, catalog) {
  const { levelId, metrics, guideline } = catalog;
  const metricWeights = [30, 20, 25, 15, 10];
  for (const [index, recruiter] of users.recruiter.slice(0, 4).entries()) {
    const rubric = recruiterRubric(add, recruiter, metrics, time);
    const reusableBank = reusableQuestionBankFixtures(add, recruiter, rubric, levelId, time);
    const avatar = ownAvatar(recruiter, index === 2 ? 1 : 0).id;
    const voice = voices[index];
    const weights = metrics.map((metric, metricIndex) => ({
      id: metric.id,
      weight: metricWeights[metricIndex],
    }));
    for (const [postingIndex, specification] of postingCases.entries()) {
      const posting = id("posting", recruiter.id, postingIndex);
      const track = tracks[(index + postingIndex) % tracks.length];
      const seniority =
        levelsForDemo[(index + postingIndex) % levelsForDemo.length];
      const title = `${track.title} at ${companies[index]}${specification.suffix}`;
      const jd = jdFixture(
        add,
        posting,
        track,
        levelId.get(seniority),
        true,
        postingIndex >= 2,
      );
      const at = time(-(12 - postingIndex / 2 + index) * day);
      const fundedAt = specification.slots
        ? time(-4 * day + postingIndex * hour)
        : null;
      let bank = [];
      let targetQuestionCount = 20;
      if (postingIndex === 0) {
        // Hybrid draft demo: 9 questions ready out of a soft Question Pool Target of 15 (6 imported from Bank + 3 custom).
        targetQuestionCount = 15;
        for (let i = 0; i < 6; i++) {
          const src = reusableBank[i];
          const q = {
            id: id("core-question", jd, "bank", i),
            jd_id: jd,
            content: src.content,
            expected_answer: src.expected_answer,
            rubric_id: src.rubric_id,
            roadmap_item_id: null,
            source_bank_question_id: src.id,
          };
          add("core_questions", q);
          bank.push({ ...q, criteria: rubric.criteria });
        }
        for (let i = 0; i < 3; i++) {
          const topic = track.topics[i % track.topics.length][0].toLowerCase();
          const q = {
            id: id("core-question", jd, "custom", i),
            jd_id: jd,
            content: `Walk through a recent ${track.tool} production trade-off in ${topic}?`,
            expected_answer: "Explain constraints, alternatives considered, and measurable verification.",
            rubric_id: rubric.id,
            roadmap_item_id: null,
            source_bank_question_id: null,
          };
          add("core_questions", q);
          bank.push({ ...q, criteria: rubric.criteria });
        }
      } else {
        bank =
          specification.bank === false
            ? []
            : questionBank(add, jd, track, [rubric]);
      }
      add("job_postings", {
        id: posting,
        title,
        jd_id: jd,
        recruiter_id: recruiter.id,
        status: specification.status,
        review_submitted: specification.submitted ?? false,
        target_question_count: targetQuestionCount,
        interview_slot: specification.slots ?? null,
        required_avatar_id: avatar,
        required_voice_id: voice.id,
        reject_reason: specification.rejection ?? null,
        location: locations[(index + postingIndex) % locations.length],
        employment_type: "full_time",
        salary_min: 18000000 + 1500000 * postingIndex,
        salary_max: 30000000 + 2100000 * postingIndex,
        interview_duration: 30,
        published_at: fundedAt,
        created_at: at,
      });
      if (bank.length)
        for (const metric of weights)
          add("metrics_percentage", {
            job_posting_id: posting,
            metric_id: metric.id,
            percentage: metric.weight,
          });
      if (fundedAt) {
        transaction(
          `fund/${posting}`,
          recruiter.id,
          "system",
          specification.slots,
          `Interview capacity of job posting ${posting}: ${title}, ${specification.slots} slots`,
          fundedAt,
        );
      }
      const used = applicationFixtures(add, time, {
        posting,
        recruiter,
        index,
        postingIndex,
        specification,
        bank,
        guideline,
        avatar,
        voice,
        weights,
      });
      if (specification.status === "closed" && specification.slots > used) {
        const unused = specification.slots - used;
        transaction(
          `refund/${posting}`,
          "system",
          recruiter.id,
          unused,
          `Refund of unused interview capacity of job posting ${posting}: ${title}, ${unused} slots`,
          time(-3 * hour),
        );
      }
    }
  }
}

async function interviewFixtures(db, add, transaction, time) {
  const { rows: levels } = await db.query(
    "SELECT id, lower(name) AS name FROM public.levels",
  );
  const { rows: allMetrics } = await db.query(
    "SELECT id, name FROM public.metrics ORDER BY id",
  );
  const metricNames = [
    "Technical Accuracy",
    "Depth of Understanding",
    "Problem-Solving & Approach",
    "Answer Relevance",
    "Communication Clarity",
  ];
  const metrics = metricNames.map((name) =>
    allMetrics.find((metric) => metric.name === name),
  );
  const levelId = new Map(levels.map(({ id, name }) => [name, id]));
  const { rows: rubrics } = await db.query(
    "SELECT id FROM public.rubrics WHERE scope = 'system' AND is_active ORDER BY id",
  );
  const { rows: criteria } = await db.query(
    "SELECT id, rubric_id, metric_id, max_points FROM public.rubric_criteria ORDER BY position",
  );
  const systemRubrics = rubrics.map((row) => ({
    ...row,
    criteria: criteria.filter((criterion) => criterion.rubric_id === row.id),
  }));
  if (
    metrics.some((metric) => !metric) ||
    levelsForDemo.some((level) => !levelId.has(level)) ||
    systemRubrics.length < 4 ||
    systemRubrics.some((rubric) => !rubric.criteria.length)
  ) {
    throw new SeedError(
      "Required levels, metrics, or system rubrics are missing. Check the applied migrations.",
    );
  }
  for (let version = 1; version <= 3; version++)
    add("interview_behavior_guidelines", {
      id: id("guideline", version),
      version,
      tone: version === 3 ? "friendly" : "neutral",
      question_length: version === 1 ? "standard" : "concise",
      follow_up_max: version === 1 ? null : 2,
      follow_up_focus: version === 3 ? "vague_only" : "standard",
      avoid_topics: ["personal_life", "politics_religion"],
      updated_by: users.admin[version - 1].id,
      created_at: time(-(21 - version) * day),
    });

  const practiceWeights = metrics.map((metric) => ({
    id: metric.id,
    weight: 1,
  }));
  const catalog = {
    levelId,
    metrics,
    systemRubrics,
    practiceWeights,
    guideline: id("guideline", 3),
  };
  practiceFixtures(add, transaction, time, catalog);
  recruitmentFixtures(add, transaction, time, catalog);
}

// A two-second, video-only synthetic clip. Its exact bytes keep the S3 ETag
// stable for replaying the recruitment recording fixture after a DB reset.
const sampleRecording = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAMGEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1OsggLw7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECfQAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAnvIargkLCBoLqBWpqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMi4wMDAwMDAwMDAAH0O2dUFz54EAo9GBAACA8AUAnQEqoABaAABHCIWFiIWEiAICAnWqA/gCBpoT4Iaqk13EOqpNdxDqqTXcQ6qk13EOqpNdxBgA/v7W8H/ziWOp3d2f/zYFc1z7mgCjmIEApwARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQFNABECAAUQrAAYABhYL/QACICBAAAAo5iBAfQAEQIABRCsABgAGFgv9AAIgIEAAACjmIECmwARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQNBABECAAUQrAAYABhYL/QACICBAAAAo5iBA+gAEQIABRCsABgAGFgv9AAIgIEAAACjl4EEjwDxAQAFEBAUYABhYL/QACICBAAAo5iBBTUAEQIABRCsABgAGFgv9AAIgIEAAACjmIEF3AARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQaDABECAAUQrAAYABhYL/QACICBAAAAo5iBBykAEQIABRCsABgAGFgv9AAIgIEAAAAcU7trkbuPs4EAt4r3gQHxggF38IED",
  "base64",
);
const recordingETag =
  '"' + createHash("md5").update(sampleRecording).digest("hex") + '"';

// Generate safe, self-contained CV and JD PDFs without touching existing uploads.
function demoPdf(lines) {
  const safe = (text) =>
    text
      .normalize("NFKD")
      .replace(/\p{Mark}/gu, "")
      .replace(/[^ -~]/g, "")
      .replace(/[()\\]/g, "\\$&");
  const text = `BT /F1 16 Tf 54 775 Td (${safe(lines[0])}) Tj /F1 11 Tf ${lines
    .slice(1)
    .map((line) => `0 -27 Td (${safe(line)}) Tj`)
    .join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0") + " 00000 n \n";
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

function mediaManifest() {
  const objects = [];
  const copy = (key, type, source) => objects.push({ key, type, source });
  const generated = (key, type, body) => objects.push({ key, type, body });
  const jdPdf = (reference, track) =>
    generated(
      jdKey(id("jd", reference)),
      "application/pdf",
      demoPdf([
        track.title,
        "RoleCue course demo - sample job description",
        `Build and verify reliable product features with ${track.tool}.`,
        ...track.topics.map(([topic, tool]) => `- ${topic}: ${tool}`),
      ]),
    );

  for (const [index, owner] of workspaces.entries()) {
    for (let position = 0; position < avatarCounts[index]; position++) {
      const avatar = ownAvatar(owner, position);
      copy(
        demoModelKey(avatar.asset),
        "model/gltf-binary",
        models[avatar.model][1],
      );
    }
  }
  for (const [index] of listingSpecs) {
    const avatar = ownAvatar(workspaces[index]);
    copy(
      `previews/${avatar.asset}.webp`,
      "image/webp",
      previewSamples[models[avatar.model][2]],
    );
  }
  for (const [index, candidate] of users.candidate.slice(0, 4).entries()) {
    jdPdf(id("profile", candidate.id, 0), tracks[index]);
  }
  for (const [index, recruiter] of users.recruiter.slice(0, 4).entries()) {
    for (const [postingIndex, specification] of postingCases.entries()) {
      const posting = id("posting", recruiter.id, postingIndex);
      const track = tracks[(index + postingIndex) % tracks.length];
      if (postingIndex >= 2) jdPdf(posting, track);
      for (const [position] of (specification.cases ?? []).entries()) {
        const candidateIndex = (position + index) % 4;
        const candidate = users.candidate[candidateIndex];
        const application = id("application", posting, candidate.id);
        generated(
          cvKey(application),
          "application/pdf",
          demoPdf([
            candidate.name,
            "RoleCue course demo - synthetic CV",
            `Target role: ${track.title}`,
            `Focus: ${tracks[candidateIndex].tool} and technical communication`,
            "Experience: built and tested a small team project and documented release checks.",
            "Availability: open to an interview this week.",
          ]),
        );
        if (
          recruitmentRecordStatus(postingIndex, position, index) === "ready" &&
          ["interviewed", "approved", "finalRejected"].includes(
            specification.cases[position],
          )
        ) {
          generated(
            recordKey(id("recruitment", application)),
            "video/webm",
            sampleRecording,
          );
        }
      }
    }
  }
  return objects;
}

function bizflyClient() {
  return new Bun.S3Client({
    bucket: required("S3_BUCKET"),
    endpoint: required("S3_ENDPOINT"),
    region: required("S3_REGION"),
    accessKeyId: required("S3_ACCESS_KEY_ID"),
    secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    sessionToken: process.env.S3_SESSION_TOKEN || undefined,
  });
}

async function mediaTarget(target) {
  if (target === "bizfly") return bizflyClient();
  if (target === "s3-compatible") {
    return new Bun.S3Client({
      bucket: required("DEMO_MEDIA_BUCKET"),
      endpoint: required("DEMO_MEDIA_ENDPOINT"),
      region: required("DEMO_MEDIA_REGION"),
      accessKeyId: required("DEMO_MEDIA_ACCESS_KEY_ID"),
      secretAccessKey: required("DEMO_MEDIA_SECRET_ACCESS_KEY"),
      sessionToken: process.env.DEMO_MEDIA_SESSION_TOKEN || undefined,
    });
  }
  if (target !== "aws")
    throw new SeedError("Media target must be bizfly, aws, or s3-compatible.");
  const region = required("DEMO_MEDIA_REGION");
  const credentialsProcess = Bun.spawn(
    ["aws", "configure", "export-credentials", "--format", "process"],
    {
      stdout: "pipe",
      stderr: "ignore",
    },
  );
  const credentialsJson = await new Response(credentialsProcess.stdout).text();
  if ((await credentialsProcess.exited) !== 0)
    throw new SeedError("The AWS CLI could not load AWS credentials.");
  const credentials = JSON.parse(credentialsJson);
  return new Bun.S3Client({
    bucket: required("DEMO_MEDIA_BUCKET"),
    region,
    endpoint: `https://s3.${region}.amazonaws.com`,
    accessKeyId: credentials.AccessKeyId,
    secretAccessKey: credentials.SecretAccessKey,
    sessionToken: credentials.SessionToken || undefined,
  });
}

async function statMedia(destination, object) {
  const file = destination.file(object.key);
  if (!(await file.exists())) return false;
  const stat = await file.stat();
  if (
    stat.size === 0 ||
    (object.body && stat.size !== object.body.length) ||
    (object.type === "video/webm" &&
      stat.etag?.replaceAll('"', "") !== recordingETag.slice(1, -1))
  ) {
    throw new SeedError(
      `Unexpected media at ${object.key}; check the demo media version.`,
    );
  }
  return true;
}

async function prepareMedia(targetName, write) {
  const destination = await mediaTarget(targetName);
  const source = write ? bizflyClient() : null;
  const sources = new Map();
  const objects = mediaManifest();
  let missing = 0;
  let created = 0;
  for (let offset = 0; offset < objects.length; offset += 6) {
    await Promise.all(
      objects.slice(offset, offset + 6).map(async (object) => {
        if (await statMedia(destination, object)) return;
        if (!write) {
          console.error(`Missing media: ${object.key}`);
          missing++;
          return;
        }
        if (object.source && !sources.has(object.source)) {
          sources.set(object.source, source.file(object.source).arrayBuffer());
        }
        const body = object.body ?? (await sources.get(object.source));
        const url = destination
          .file(object.key)
          .presign({ method: "PUT", expiresIn: 60, type: object.type });
        const result = await fetch(url, {
          method: "PUT",
          body,
          redirect: "error",
          signal: AbortSignal.timeout(90_000),
          headers: { "Content-Type": object.type, "If-None-Match": "*" },
        });
        await result.body?.cancel();
        if (!result.ok && result.status !== 412) {
          throw new SeedError(
            `Could not prepare ${object.key} (HTTP ${result.status}).`,
          );
        }
        if (!(await statMedia(destination, object)))
          throw new SeedError(`Media upload is missing at ${object.key}.`);
        created += Number(result.ok);
      }),
    );
  }
  if (missing)
    throw new SeedError(
      `${missing} of ${objects.length} demo objects are missing.`,
    );
  console.log(
    `Checked ${objects.length} demo media objects on ${targetName}. Created ${created}.`,
  );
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

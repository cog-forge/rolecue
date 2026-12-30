import { SeedError, id, day } from "./core.mjs";
import { users, identities } from "./accounts.mjs";
import { levelsForDemo } from "./catalog.mjs";
import { avatarFixtures } from "./avatars.mjs";
import { billingFixtures } from "./billing.mjs";
import { practiceFixtures } from "./practice.mjs";
import { recruitmentFixtures } from "./recruitment.mjs";
import { adminFixtures } from "./admin.mjs";
import { aiCostFixtures } from "./aicost.mjs";

export async function buildFixtures(db, add, now, records) {
  const time = (offset) => new Date(now.getTime() + offset);
  // Every Candidate and Recruiter has a wallet; Admins have none.
  const balances = new Map(
    identities.filter((user) => user.role !== "admin").map((user) => [user.id, 0]),
  );
  const ledger = [];
  const transaction = (key, from, to, amount, description, at, extra = {}) => {
    const {
      status = "success",
      currency = "COIN",
      orderCode = null,
      idempotency = null,
      expectedVnd = null,
      priceUsdCents = null,
    } = extra;
    const transactionId = id("transaction", key);
    ledger.push({ from, to, amount, status, at });
    add("transactions", {
      id: transactionId,
      amount,
      from,
      to,
      description,
      currency,
      status,
      payos_order_code: orderCode,
      idempotency_key: idempotency,
      expected_vnd: expectedVnd,
      price_usd_cents: priceUsdCents,
      created_at: at,
    });
    if (status !== "success") return transactionId;
    if (balances.has(from)) balances.set(from, balances.get(from) - amount);
    if (balances.has(to)) balances.set(to, balances.get(to) + amount);
    return transactionId;
  };
  // A wallet's balance just before a moment, from the ledger written so far.
  const balanceAt = (userId, at) =>
    ledger
      .filter((row) => row.status === "success" && row.at < at)
      .reduce((sum, row) => sum + (row.to === userId ? row.amount : 0) - (row.from === userId ? row.amount : 0), 0);
  billingFixtures(add, transaction, time);
  avatarFixtures(add, transaction, time);
  await interviewFixtures(db, add, transaction, time);
  adminFixtures(add, transaction, time, balanceAt);
  await aiCostFixtures(db, add, time, records);
  for (const [userId, balance] of balances) {
    if (balance < 0) throw new SeedError("A demo wallet is overdrawn.");
    add("wallets", { id: id("wallet", userId), user_id: userId, balance });
  }
}

export async function interviewFixtures(db, add, transaction, time) {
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
  // The Scholarship and VIP columns of the plan matrix (migrations only fill Starter, Growth and Enterprise).
  for (const [tier, limits] of [
    ["scholarship", { "qbank.max_active_questions": 200, "qbank.max_custom_labels": 80, "qbank.max_labels_per_question": 12, "qbank.max_saved_filters": 10, "qbank.max_bulk_items": 60 }],
    ["vip", { "qbank.max_active_questions": 2000, "qbank.max_custom_labels": 500, "qbank.max_labels_per_question": 30, "qbank.max_saved_filters": 100, "qbank.max_bulk_items": 200, "qbank.semantic_dedup_enabled": true }],
  ])
    for (const [key, value] of Object.entries(limits))
      add("plan_entitlements", { plan_tier: tier, key, value: JSON.stringify(value) });
  // A daily free allowance next to the monthly ones.
  add("ai_free_quotas", { provider: "azure_speech", meter: "audio_seconds", period: "day", limit_quantity: "900" });
  for (let version = 1; version <= 4; version++)
    add("interview_behavior_guidelines", {
      id: id("guideline", version),
      version,
      tone: ["neutral", "formal", "challenging", "friendly"][version - 1],
      question_length: version === 1 ? "standard" : "concise",
      follow_up_max: version === 1 ? null : 2,
      follow_up_focus: ["standard", "thorough", "standard", "vague_only"][version - 1],
      avoid_topics: ["personal_life", "politics_religion"],
      updated_by: users.admin[version - 1].id,
      created_at: time(-(103 - version) * day),
    });

  const practiceWeights = metrics.map((metric) => ({
    id: metric.id,
    weight: 1,
  }));
  const { rows: topics } = await db.query(
    "SELECT id, slug FROM public.question_topics WHERE owner_id IS NULL AND depth = 2",
  );
  const catalog = {
    levelId,
    topicId: new Map(topics.map(({ id: topic, slug }) => [slug, topic])),
    metrics,
    systemRubrics,
    practiceWeights,
    guideline: id("guideline", 4),
  };
  practiceFixtures(add, transaction, time, catalog);
  recruitmentFixtures(add, transaction, time, catalog);
}

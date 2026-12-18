import { id, day, hour, json } from "./core.mjs";
import { users, edge } from "./accounts.mjs";

const [baoAdmin, namAdmin, khangAdmin] = users.admin;
const [baoRecruiter, namRecruiter, khangRecruiter, anhRecruiter] = users.recruiter;
const [, namCandidate, , anhCandidate] = users.candidate;

// Admin business settings are append-only versions; the latest equals the built-in defaults, so the demo
// behaves like a fresh deployment while the history shows two earlier changes.
const settingsDefaults = {
  practice_price_coins: 5,
  inventory_slot_price_coins: 1,
  interview_slot_price_coins: 5,
  marketplace_min_price_coins: 1,
  marketplace_max_price_coins: 1_000_000,
  core_questions: 8,
  follow_ups_per_question: 1,
  question_bank_size: 50,
  min_questions_per_topic: 5,
  abandoned_session_minutes: 15,
  stale_recording_grace_minutes: 5,
  reusable_question_bank_limit: 100,
  max_active_job_postings: 20,
  daily_ai_actions_limit: 100,
  adaptive_interview: true,
  clarifications_per_question: 2,
  clarifications_per_session: 8,
  voice_interrupt_enabled: false,
};

function settingsFixtures(add, time) {
  const versions = [
    [baoAdmin, 80, { practice_price_coins: 3, interview_slot_price_coins: 3, clarifications_per_session: 6 }],
    [namAdmin, 30, { clarifications_per_question: 3, voice_interrupt_enabled: true }],
    [khangAdmin, 6, {}],
  ];
  for (const [index, [admin, daysAgo, changes]] of versions.entries()) {
    add("business_settings", {
      id: id("business-settings", index + 1),
      version: index + 1,
      ...settingsDefaults,
      ...changes,
      updated_by: admin.id,
      created_at: time(-daysAgo * day),
    });
  }
}

function audit(add, key, row) {
  add("admin_audit_logs", {
    id: id("admin-audit", key),
    delta_amount: null,
    transaction_id: null,
    idempotency_key: null,
    ...row,
    before_state: json(row.before_state),
    after_state: json(row.after_state),
  });
}

const configKeys = [
  "question_bank_limit",
  "max_active_job_postings",
  "interview_slot_price_coins",
  "practice_price_coins",
  "daily_ai_actions_limit",
  "plan_tier",
  "feature_flags",
];
const emptyConfig = Object.fromEntries(configKeys.map((key) => [key, key === "feature_flags" ? {} : null]));

// Account configs: plan tiers on the Recruiters, and overrides an Admin set with a reason.
function configFixtures(add, time) {
  const configs = [
    [baoRecruiter, baoAdmin, 40, { plan_tier: "growth", max_active_job_postings: 30 }, "Quota request approved: more active postings for campus hiring."],
    [namRecruiter, namAdmin, 35, { plan_tier: "starter" }, "Trial ended; moved to the starter plan."],
    [khangRecruiter, khangAdmin, 25, { plan_tier: "vip" }, "Partner company under the university programme."],
    [edge.hoa.recruiter, baoAdmin, 12, {
      plan_tier: "enterprise",
      max_active_job_postings: 50,
      interview_slot_price_coins: 4,
      daily_ai_actions_limit: 500,
    }, "Enterprise contract signed for the 2027 hiring season."],
    [edge.hoa.candidate, namAdmin, 10, {
      plan_tier: "scholarship",
      practice_price_coins: 0,
      daily_ai_actions_limit: 200,
    }, "Scholarship student: free practice interviews."],
  ];
  for (const [user, admin, daysAgo, values, reason] of configs) {
    const row = { ...emptyConfig, ...values };
    add("user_configs", {
      user_id: user.id,
      question_bank_limit: row.question_bank_limit,
      max_active_job_postings: row.max_active_job_postings,
      interview_slot_price_coins: row.interview_slot_price_coins,
      practice_price_coins: row.practice_price_coins,
      daily_ai_actions_limit: row.daily_ai_actions_limit,
      plan_tier: row.plan_tier,
      feature_flags: json({}),
      updated_by: admin.id,
      updated_at: time(-daysAgo * day),
    });
    audit(add, `config/${user.id}`, {
      actor_admin_id: admin.id,
      target_user_id: user.id,
      action: "user_config_update",
      before_state: emptyConfig,
      after_state: row,
      reason,
      created_at: time(-daysAgo * day),
    });
  }
}

// Entitlement overrides (permanent, expiring, already expired) and the requests behind them.
function entitlementFixtures(add, time) {
  const overrides = [
    [edge.hoa.recruiter, "qbank.max_custom_fields", 10, null, baoAdmin, 12, "Enterprise contract includes custom fields."],
    [namRecruiter, "qbank.max_saved_filters", 15, time(20 * day), namAdmin, 9, "Temporary increase for the December hiring push."],
    [khangRecruiter, "qbank.max_active_questions", 150, null, khangAdmin, 15, "Approved limit request for a larger bank."],
    [anhRecruiter, "qbank.max_labels_per_question", 15, time(-3 * day), baoAdmin, 33, "Trial of more labels per question; ended."],
  ];
  for (const [user, key, value, expires, admin, daysAgo, reason] of overrides) {
    add("account_entitlement_overrides", {
      user_id: user.id,
      key,
      value: json(value),
      reason,
      expires_at: expires,
      set_by: admin.id,
      set_at: time(-daysAgo * day),
    });
    audit(add, `override/${user.id}/${key}`, {
      actor_admin_id: admin.id,
      target_user_id: user.id,
      action: "entitlement_override",
      before_state: { value: null },
      after_state: { value },
      reason,
      created_at: time(-daysAgo * day),
    });
  }
  // A plan value and a system default an Admin changed; both now equal what the migrations hold.
  audit(add, "plan/growth/qbank.max_saved_filters", {
    actor_admin_id: baoAdmin.id,
    target_user_id: baoAdmin.id,
    action: "entitlement_plan_update",
    before_state: { value: 20 },
    after_state: { value: 30 },
    reason: "plan growth qbank.max_saved_filters",
    created_at: time(-50 * day),
  });
  audit(add, "default/qbank.max_saved_filters", {
    actor_admin_id: namAdmin.id,
    target_user_id: namAdmin.id,
    action: "entitlement_default_update",
    before_state: { value: 3 },
    after_state: { value: 5 },
    reason: "system default qbank.max_saved_filters",
    created_at: time(-48 * day),
  });

  const limitRequests = [
    [namRecruiter, "qbank.max_active_questions", 100, 300, "pending", null, null, null, 1, "Our bank covers four tracks and is close to the limit."],
    [khangRecruiter, "qbank.max_active_questions", 100, 200, "approved", 150, khangAdmin, "Approved at 150 for now.", 16, "Preparing banks for three new teams."],
    [anhRecruiter, "qbank.max_custom_labels", 50, 500, "rejected", null, baoAdmin, "Archive unused labels first; 50 is enough for the current bank.", 21, "We want a label per candidate source."],
    [edge.hoa.recruiter, "qbank.max_saved_filters", 5, 20, "cancelled", null, null, null, 14, "More saved filters for the hiring panel."],
  ];
  for (const [user, key, current, requested, status, granted, admin, note, daysAgo, reason] of limitRequests) {
    add("bank_limit_requests", {
      id: id("bank-limit-request", user.id, key),
      owner_id: user.id,
      key,
      current_limit: current,
      requested_value: requested,
      reason,
      status,
      granted_value: granted,
      decision_note: note,
      decided_by: admin?.id ?? null,
      decided_at: ["approved", "rejected"].includes(status) ? time(-(daysAgo - 1) * day) : null,
      created_at: time(-daysAgo * day),
    });
  }

  const quotaRequests = [
    [namRecruiter, "daily_ai_actions_limit", 100, 300, "pending", null, "", null, 1, "Generating banks for five postings this week."],
    [baoRecruiter, "max_active_job_postings", 20, 40, "approved", 30, "Approved 30 for the campus season.", baoAdmin, 41, "Campus hiring needs more open postings."],
    [anhCandidate, "daily_ai_actions_limit", 100, 1000, "rejected", null, "100 a day covers several full practice sessions.", namAdmin, 18, "I want to practise all day before my interview."],
    [edge.hoa.candidate, "daily_ai_actions_limit", 100, 200, "approved", 200, "Scholarship plan.", namAdmin, 11, "Scholarship programme practice plan."],
  ];
  for (const [user, key, previous, requested, status, approved, note, admin, daysAgo, reason] of quotaRequests) {
    add("quota_requests", {
      id: id("quota-request", user.id, key),
      user_id: user.id,
      quota_key: key,
      previous,
      requested,
      reason,
      status,
      approved,
      note,
      decided_by: admin?.id ?? null,
      decided_at: status === "pending" ? null : time(-(daysAgo - 1) * day),
      created_at: time(-daysAgo * day),
    });
  }
}

// Question Bank capacity bought with coins: a block running now and one that expired and was enforced.
function capacityFixtures(add, transaction, time) {
  const blocks = [
    [baoRecruiter, "demo-capacity-current", 2, -10, 20, null],
    [baoRecruiter, "demo-capacity-expired", 1, -55, -25, -11],
    [namRecruiter, "demo-capacity-renewal", 1, -3, 27, null],
  ];
  for (const [user, key, coins, start, end, enforced] of blocks) {
    const questions = coins * 100;
    add("bank_capacity_purchases", {
      id: id("bank-capacity", user.id, key),
      owner_id: user.id,
      coins,
      questions,
      idempotency_key: key,
      created_at: time(start * day),
      starts_at: time(start * day),
      expires_at: time(end * day),
      enforced_at: enforced === null ? null : time(enforced * day),
    });
    transaction(
      `qbank-capacity/${user.id}/${key}`,
      user.id,
      "system",
      coins,
      `Question Bank capacity: ${questions} questions for ${coins} coin(s)`,
      time(start * day),
      { idempotency: `qbank-capacity-${key}` },
    );
  }
}

// Coin adjustments an Admin made, with the balances before and after them.
function walletAdjustments(add, transaction, time, balanceAt) {
  const adjustments = [
    [anhCandidate, baoAdmin, 50, 26, "Compensation for a practice session lost to an outage", "outage-1126"],
    [namRecruiter, khangAdmin, -10, 13, "Reverse a duplicate refund", "dup-refund-1205"],
    [edge.hoa.candidate, namAdmin, 30, 9, "Scholarship welcome credit", "scholarship-welcome"],
  ];
  for (const [user, admin, delta, daysAgo, reason, key] of adjustments) {
    const at = time(-daysAgo * day);
    const scoped = `adj1:${user.id}:${key}`;
    const before = balanceAt(user.id, at);
    const transactionId = transaction(
      `admin-adjust/${user.id}/${key}`,
      delta > 0 ? "system" : user.id,
      delta > 0 ? user.id : "system",
      Math.abs(delta),
      `Admin adjustment: ${reason}`,
      at,
      { idempotency: scoped },
    );
    audit(add, `wallet/${user.id}/${key}`, {
      actor_admin_id: admin.id,
      target_user_id: user.id,
      action: "wallet_adjust",
      delta_amount: delta,
      before_state: { coin_balance: before },
      after_state: { coin_balance: before + delta },
      reason,
      transaction_id: transactionId,
      idempotency_key: scoped,
      created_at: at,
    });
  }
}

// Who locked the edge accounts, and an earlier lock that was lifted again.
function lockAudits(add, time) {
  const linhAdmin = edge.linh.admin;
  const entries = [
    [edge.linh.candidate, "account_lock", 2, "Shared interview questions publicly during an active interview window."],
    [edge.linh.recruiter, "account_lock", 2, "Job postings did not describe a real open role."],
    [namCandidate, "account_lock", 30, "Unusual sign-in activity from several countries."],
    [namCandidate, "account_unlock", 29, "account_unlock"],
  ];
  for (const [user, action, daysAgo, reason] of entries) {
    const locking = action === "account_lock";
    audit(add, `${action}/${user.id}/${daysAgo}`, {
      actor_admin_id: linhAdmin.id,
      target_user_id: user.id,
      action,
      before_state: { is_locked: !locking },
      after_state: { is_locked: locking },
      reason,
      created_at: time(-daysAgo * day + hour),
    });
  }
}

export function adminFixtures(add, transaction, time, balanceAt) {
  settingsFixtures(add, time);
  configFixtures(add, time);
  entitlementFixtures(add, time);
  capacityFixtures(add, transaction, time);
  walletAdjustments(add, transaction, time, balanceAt);
  lockAudits(add, time);
}

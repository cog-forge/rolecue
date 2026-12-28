import { createHash } from "node:crypto";
import { SeedError, id, day, hour } from "./core.mjs";
import { users } from "./accounts.mjs";

// The AI cost ledger an Admin reads (KAN-396): one row per billable provider call, derived from the sessions,
// postings and documents the seed wrote, so the totals line up with the activity on screen. Only final
// statuses: `sent` is a call still in flight.
const routes = {
  tts_interviewer: ["azure_speech", "neural", "southeastasia"],
  stt_answer: ["azure_speech", "fast-transcription", "southeastasia"],
  interview_signal: ["groq", "openai/gpt-oss-20b", ""],
  follow_up: ["azure_foundry", "gpt-5.4-mini", "eastus2"],
  interview_clarify: ["azure_foundry", "gpt-5.4-mini", "eastus2"],
  reverse_answer: ["azure_foundry", "gpt-5.4-mini", "eastus2"],
  embedding: ["azure_foundry", "text-embedding-3-small", "eastus2"],
  evaluation: ["azure_foundry", "gpt-5.4", "eastus2"],
  video_analysis: ["azure_content_understanding", "video", "southeastasia"],
  hiring_decision: ["clef", "clef", ""],
  hiring_explanation: ["azure_foundry", "gpt-5.4-mini", "eastus2"],
  jd_extraction: ["azure_foundry", "gpt-5.4-mini", "eastus2"],
  jd_pdf_read: ["azure_foundry", "gpt-5.4-mini", "eastus2"],
  question_bank: ["azure_foundry", "gpt-5.4", "eastus2"],
  moderation_review: ["clef", "clef-flash", ""],
  bank_classify: ["groq", "openai/gpt-oss-20b", ""],
};
// Calls that count as a daily AI action for the person who made them. Reading an uploaded JD PDF (jd_pdf_read)
// is not one, for Role Profiles and Job Postings alike.
const actionTasks = new Set([
  "follow_up",
  "interview_clarify",
  "reverse_answer",
  "evaluation",
  "hiring_decision",
  "jd_extraction",
  "question_bank",
]);

function tokens(input, output, cached = 0) {
  const meters = [["input_tokens", input]];
  if (cached) meters.push(["cached_input_tokens", cached]);
  if (output) meters.push(["output_tokens", output]);
  return meters;
}

export async function aiCostFixtures(db, add, time, records) {
  const { rows: rateRows } = await db.query(
    `SELECT DISTINCT ON (provider, model, meter) id, provider, model, meter, unit_size, usd
       FROM public.ai_price_rates ORDER BY provider, model, meter, effective_from DESC, created_at DESC`,
  );
  const rates = new Map(rateRows.map((row) => [`${row.provider}|${row.model}|${row.meter}`, row]));
  const by = (table, key = "id") => new Map(records[table].map((row) => [row[key], row]));
  const profiles = by("role_profiles");
  const applications = by("applications");
  const postings = by("job_postings");
  const postingByJd = new Map(records.job_postings.map((row) => [row.jd_id, row]));
  const profileByJd = new Map(records.role_profiles.map((row) => [row.jd_id, row]));
  const people = (interview) => {
    if (interview.type === "practice") {
      const candidate = profiles.get(interview.role_profile_id).candidate_id;
      return [candidate, candidate];
    }
    const application = applications.get(interview.application_id);
    return [application.candidate_id, postings.get(application.job_posting_id).recruiter_id];
  };

  const calls = [];
  let sequence = 0;
  const call = (task, at, meters, { interview = null, actor = null, billed = null, operation = null } = {}) => {
    const [provider, model, region] = routes[task];
    const n = ++sequence;
    const callId = id("ai-call", n);
    // About one call in 30 fails, one in 90 came back without usage, one in 200 never got an answer.
    const status = n % 200 === 7 ? "unknown" : n % 90 === 11 ? "missing_usage" : n % 30 === 3 ? "failed" : "succeeded";
    const billable = status === "succeeded";
    let cost = 0;
    const meterRows = [];
    for (const [line, [meter, quantity]] of meters.entries()) {
      const rate = rates.get(`${provider}|${model}|${meter}`);
      if (!rate) throw new SeedError(`No AI price for ${provider} ${model} ${meter}.`);
      const lineCost = (quantity / Number(rate.unit_size)) * Number(rate.usd);
      cost += lineCost;
      meterRows.push({
        call_id: callId,
        line: line + 1,
        meter,
        rate_provider: provider,
        rate_model: model,
        quantity,
        rate_id: rate.id,
        cost_usd: lineCost.toFixed(10),
      });
    }
    calls.push({
      row: {
        id: callId,
        operation_id: operation ?? id("ai-operation", n),
        task,
        interview_id: interview,
        provider,
        model,
        region,
        status,
        reason: status === "failed" ? ["timeout", "rate_limited", "provider_error"][n % 3] : "",
        provider_request_id: `req_${createHash("sha256").update(String(n)).digest("hex").slice(0, 20)}`,
        ref: null,
        sent_at: at,
        finished_at: status === "unknown" ? null : new Date(at.getTime() + 1_200 + (n % 9) * 400),
        cost_usd: billable ? cost.toFixed(10) : null,
        actor_user_id: actor,
        billed_user_id: billed,
      },
      meters: billable ? meterRows : [],
      cost: billable ? cost : 0,
    });
  };

  const turnsByInterview = groupBy(records.conversation_turns, "interview_id");
  const questionsByInterview = groupBy(records.interview_questions, "interview_id");
  const clarifications = groupBy(records.interview_clarifications, "interview_id");
  const reverse = groupBy(records.interview_reverse_exchanges, "interview_id");
  for (const interview of records.interviews) {
    const [actor, billed] = people(interview);
    const who = { interview: interview.id, actor, billed };
    for (const question of questionsByInterview.get(interview.id) ?? []) {
      if (!question.asked_at) continue;
      call("tts_interviewer", question.asked_at, [["characters", question.spoken_text.length + 40]], who);
    }
    for (const turn of turnsByInterview.get(interview.id) ?? []) {
      if (!turn.answer) continue;
      const words = turn.answer.split(/\s+/).length;
      call("stt_answer", turn.answered_at, [["audio_seconds", Math.round(words * 0.42 * 10) / 10]], who);
      if (turn.kind === "core") {
        call("interview_signal", turn.answered_at, tokens(900, 30), who);
      } else {
        call("follow_up", turn.asked_at, tokens(1_400, 90, 600), who);
      }
    }
    for (const clarification of clarifications.get(interview.id) ?? [])
      for (const _ of clarification.texts) call("interview_clarify", clarification.updated_at, tokens(700, 60), who);
    for (const exchange of reverse.get(interview.id) ?? []) {
      if (exchange.reply_source === "fixed" && exchange.fixed_reason !== "provider_error") continue;
      call("embedding", exchange.created_at, [["input_tokens", 24]], who);
      call("reverse_answer", exchange.created_at, tokens(2_200, 110), who);
    }
    const evaluated = new Date(interview.completed_at.getTime() + 2 * 60_000);
    const attempts = interview.evaluation_status === "failed" ? interview.evaluation_attempts : 1;
    for (let attempt = 0; attempt < attempts; attempt++)
      call("evaluation", new Date(evaluated.getTime() + attempt * 5 * 60_000), tokens(6_000, 1_200), {
        ...who,
        operation: id("evaluation", interview.id),
      });
  }
  // A queued analysis has not reached the provider yet, so it has no call.
  for (const analysis of records.application_video_analyses.filter((row) => row.started_at)) {
    const application = applications.get(analysis.application_id);
    const recruiter = postings.get(application.job_posting_id).recruiter_id;
    call(
      "video_analysis",
      analysis.started_at,
      analysis.status === "succeeded"
        ? [["video_seconds", 1_320], ["contextualization_tokens", 52_000]]
        : [["video_seconds", 0]],
      { interview: analysis.interview_id, actor: recruiter, billed: recruiter },
    );
  }
  for (const advice of records.application_ai_advice) {
    const application = applications.get(advice.application_id);
    const recruiter = postings.get(application.job_posting_id).recruiter_id;
    const who = { actor: recruiter, billed: recruiter };
    call("hiring_decision", advice.created_at, [["input_tokens", 2_500]], who);
    if (advice.explanation_source === "model")
      call("hiring_explanation", advice.created_at, tokens(1_800, 220), who);
  }
  for (const jd of records.job_descriptions) {
    const posting = postingByJd.get(jd.id);
    const profile = profileByJd.get(jd.id);
    const owner = posting?.recruiter_id ?? profile?.candidate_id;
    const at = posting?.created_at ?? profile?.created_at;
    if (!owner) continue;
    // An uploaded PDF is read once by the model, as page images, before anything is extracted from it.
    if (jd.content_path) call("jd_pdf_read", at, tokens(2_600, 900), { actor: owner, billed: owner });
    if (!jd.refinement_note) continue;
    call("jd_extraction", at, tokens(3_000, 800), { actor: owner, billed: owner });
    if (posting && posting.review_submitted) {
      call("question_bank", new Date(at.getTime() + hour), tokens(4_000, 6_000), { actor: owner, billed: owner });
      call("moderation_review", new Date(at.getTime() + 2 * hour), [["input_tokens", 2_000]], { actor: owner, billed: owner });
    }
  }
  for (const passage of records.recruiter_document_passages)
    call("embedding", passage.created_at, [["input_tokens", 180]], {});
  for (const question of records.reusable_questions)
    call("bank_classify", question.created_at, tokens(400, 20), { actor: question.owner_id, billed: question.owner_id });

  for (const { row, meters } of calls) {
    add("ai_usage_calls", row);
    for (const meter of meters) add("ai_usage_meters", meter);
  }
  costConfig(add, time, calls);
  dailyUsage(add, time, calls);
}

function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return groups;
}

function monthStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

// Exchange rates, the monthly threshold and its alerts, a reconciliation against a provider bill and a reprice.
function costConfig(add, time, calls) {
  const [baoAdmin, namAdmin, khangAdmin] = users.admin;
  const fx = [
    [90, 25_310, "Vietcombank sell rate"],
    [45, 25_420, "Vietcombank sell rate"],
    [5, 25_585, "Vietcombank sell rate"],
  ];
  for (const [daysAgo, rate, source] of fx)
    add("ai_fx_rates", {
      id: id("fx", daysAgo),
      vnd_per_usd: rate,
      effective_at: time(-daysAgo * day),
      source,
      created_by: baoAdmin.id,
      created_at: time(-daysAgo * day),
    });

  const thisMonth = monthStart(time(0));
  const lastMonth = monthStart(new Date(thisMonth.getTime() - day));
  const total = (from, to) =>
    calls.reduce((sum, c) => (c.row.sent_at >= from && c.row.sent_at < to ? sum + c.cost : sum), 0);
  const current = total(thisMonth, time(day));
  const previous = total(lastMonth, thisMonth);
  // Thresholds set so the current month has crossed the latest one, and last month's alert was withdrawn
  // after the reprice lowered its total.
  const earlier = Math.max(0.01, Math.floor(previous * 90) / 100);
  const latest = Math.max(0.01, Math.floor(current * 60) / 100);
  add("ai_cost_thresholds", { id: id("ai-threshold", 1), usd: earlier, updated_by: namAdmin.id, created_at: time(-60 * day) });
  add("ai_cost_thresholds", { id: id("ai-threshold", 2), usd: latest, updated_by: khangAdmin.id, created_at: time(-12 * day) });
  add("ai_cost_alerts", {
    id: id("ai-alert", "previous"),
    month: lastMonth.toISOString().slice(0, 10),
    threshold_usd: earlier,
    total_usd: (previous * 1.12).toFixed(10),
    incomplete: false,
    created_at: new Date(thisMonth.getTime() - 3 * day),
    withdrawn_at: time(-14 * day),
  });
  add("ai_cost_alerts", {
    id: id("ai-alert", "current"),
    month: thisMonth.toISOString().slice(0, 10),
    threshold_usd: latest,
    total_usd: current.toFixed(10),
    incomplete: calls.some((c) => c.row.status === "unknown" && c.row.sent_at >= thisMonth),
    created_at: time(-2 * day),
    withdrawn_at: null,
  });
  add("ai_reprice_runs", {
    id: id("ai-reprice", 1),
    from_at: lastMonth,
    provider: "groq",
    model: "openai/gpt-oss-20b",
    rows_changed: calls.filter((c) => c.row.provider === "groq" && c.row.sent_at >= lastMonth && c.row.sent_at < time(-14 * day)).length,
    total_before: (previous * 1.12).toFixed(10),
    total_after: previous.toFixed(10),
    run_by: khangAdmin.id,
    created_at: time(-14 * day),
  });
  const byProvider = (provider) =>
    calls.reduce(
      (sum, c) => (c.row.provider === provider && c.row.sent_at >= lastMonth && c.row.sent_at < thisMonth ? sum + c.cost : sum),
      0,
    );
  const period = [lastMonth.toISOString().slice(0, 10), new Date(thisMonth.getTime() - day).toISOString().slice(0, 10)];
  add("ai_reconciliations", {
    id: id("ai-reconciliation", "azure_foundry"),
    provider: "azure_foundry",
    resource: "rolecue-foundry",
    period_start: period[0],
    period_end: period[1],
    amount: (byProvider("azure_foundry") * 1.04).toFixed(4),
    currency: "USD",
    vnd_per_usd: null,
    environment_only: false,
    source: "Azure Cost Management export",
    difference_reason: "The bill includes calls from the staging environment.",
    created_by: baoAdmin.id,
    created_at: time(-10 * day),
  });
  add("ai_reconciliations", {
    id: id("ai-reconciliation", "azure_speech"),
    provider: "azure_speech",
    resource: "rolecue-speech",
    period_start: period[0],
    period_end: period[1],
    amount: (byProvider("azure_speech") * 25_420).toFixed(4),
    currency: "VND",
    vnd_per_usd: 25_420,
    environment_only: true,
    source: "Invoice from the Azure reseller",
    difference_reason: "Matches the ledger within rounding.",
    created_by: namAdmin.id,
    created_at: time(-9 * day),
  });
}

// The per-day AI action counters behind the daily limit, for the last two weeks.
function dailyUsage(add, time, calls) {
  const since = time(-14 * day);
  const counts = new Map();
  for (const { row } of calls) {
    if (!row.actor_user_id || !actionTasks.has(row.task) || row.sent_at < since) continue;
    const key = `${row.actor_user_id}|${row.sent_at.toISOString().slice(0, 10)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // nam.recruiter is close to today's limit of 100.
  const today = time(0).toISOString().slice(0, 10);
  counts.set(`${users.recruiter[1].id}|${today}`, 97);
  for (const [key, value] of counts) {
    const [userId, date] = key.split("|");
    add("llm_usage", { user_id: userId, day: date, calls: value, updated_at: time(0) });
  }
}

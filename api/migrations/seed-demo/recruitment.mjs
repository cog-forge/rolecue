import { id, hour, day, cvKey } from "./core.mjs";
import { users, companies, poolUsers, poolCompanies } from "./accounts.mjs";
import { voices, tracks, levelsForDemo, locations, interviewRoom } from "./catalog.mjs";
import { ownAvatar, poolAvatar } from "./avatars.mjs";
import { knowledgeFixtures, reverseExchanges } from "./knowledge.mjs";
import { appendInterview } from "./interviews.mjs";
import { jdFixture, questionBank } from "./practice.mjs";
import { reusableQuestionBankFixtures } from "./qbank.mjs";

export function recruiterRubric(add, owner, metrics, time) {
  const rubricId = id("rubric", owner.id);
  add("rubrics", {
    id: rubricId,
    owner_id: owner.id,
    scope: "recruiter",
    name: "Technical interview debrief",
    description: "Assess concrete examples, reasoning and clear explanations.",
    question_type: "structured_debrief",
    is_active: true,
    created_at: time(-100 * day),
    updated_at: time(-100 * day),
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
    created_at: time(-110 * day),
    updated_at: time(-60 * day),
  });
  add("rubric_criteria", {
    ...criteria[0],
    id: id("criterion", archived, 0),
    rubric_id: archived,
  });
  return { id: rubricId, criteria };
}

// The version in api/internal/pkg/postingpolicy/posting-policy.json. Written out because the seed can run where
// only the migrations are mounted.
const policyVersion = "1.0";

const answer = "answer";
const reachedNot = "notReached";

export const postingCases = [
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
    goal: true,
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
    goal: true,
    advice: true,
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
    goal: true,
    advice: true,
    // Ran about two months ago, so history and charts reach back.
    ago: 55,
  },
  {
    suffix: " · Needs revision",
    status: "rejected",
    rejection: "Clarify the seniority and align the required skills with the question bank.",
    // JP-07: title, level and requirements match the JD. JP-11: questions follow the requirements.
    rejectedRules: ["JP-07", "JP-11"],
    comments: true,
  },
  // Rejected once, fixed and sent back: the Admin queue shows a resubmission with the earlier reason.
  {
    suffix: " · Resubmitted",
    status: "pending",
    submitted: true,
    submissions: 2,
    lastRejection: "The question bank repeats the same topic. Add questions on testing and rollout.",
    rejectedRules: ["JP-11"],
    comments: true,
  },
  // Sent for review, then taken back by the Recruiter to edit.
  { suffix: " · Withdrawn from review", status: "pending", withdrawn: true, submissions: 1 },
  // Every way a recruitment session can end, ready for the final decision.
  {
    suffix: " · Interview edge cases",
    status: "intake_closed",
    slots: 6,
    submitted: true,
    duration: 20,
    goal: true,
    advice: true,
    cases: [
      {
        is: "interviewed",
        endReason: "timed_out",
        script: [answer, answer, answer, answer, answer, "unanswered", reachedNot, reachedNot],
      },
      {
        is: "interviewed",
        endReason: "abandoned",
        script: [answer, answer, answer, "unanswered", reachedNot, reachedNot, reachedNot, reachedNot],
      },
      {
        is: "interviewed",
        endReason: "stopped_early",
        grade: "weak",
        script: [answer, answer, { do: "skip" }, reachedNot, reachedNot, reachedNot, reachedNot, reachedNot],
      },
      {
        is: "interviewed",
        endReason: "left",
        script: [answer, answer, answer, answer, "sttFailed", reachedNot, reachedNot, reachedNot],
      },
      {
        is: "interviewed",
        script: [answer, { do: "skip" }, answer, answer, { do: "skip" }, answer, answer, answer],
      },
    ],
  },
];
// bao.recruiter's busiest posting: sixteen applicants from the applicant pool.
const highVolumeCase = {
  suffix: " · High volume",
  status: "open",
  slots: 30,
  submitted: true,
  goal: true,
  pool: true,
  cases: [
    ...Array(6).fill("pending"),
    ...Array(3).fill("eligible"),
    ...Array(4).fill("interviewed"),
    ...Array(3).fill("screenRejected"),
  ],
};

export const applicationStates = {
  pending: "pending",
  eligible: "interview_eligible",
  interviewed: "interviewed",
  approved: "approved",
  finalRejected: "rejected",
  screenRejected: "rejected",
  expired: "rejected",
};
export const applicationReasons = {
  finalRejected: "Strong fundamentals. The panel needed a more detailed verification plan.",
  screenRejected: "The CV does not show the required experience for this posting.",
  expired: "The 24-hour interview window expired.",
};
const hasInterview = (scenario) => ["interviewed", "approved", "finalRejected"].includes(scenario);

// A finished recruitment session always has a final recording state: `none` would be read by the stale
// recording job as an upload that never came, and turned into `failed`.
export function recruitmentRecordStatus(postingIndex, position, recruiterIndex) {
  if (postingIndex === 9 && position === 1) return "deleted";
  if (postingIndex === 7 && position > 0) return "failed";
  if (postingIndex === 4 && recruiterIndex % 2 === 1) return "failed";
  if (postingIndex === 13 && position === 2) return "failed";
  return "ready";
}

// Every posting and application the seed writes, without touching the database, so the media manifest names
// exactly the CVs, JDs and recordings the fixtures point at.
export function recruitmentPlan() {
  const plans = [];
  for (const [index, recruiter] of users.recruiter.slice(0, 4).entries()) {
    const cases = index === 0 ? [...postingCases, highVolumeCase] : postingCases;
    for (const [postingIndex, specification] of cases.entries()) {
      const posting = id("posting", recruiter.id, postingIndex);
      const track = tracks[(index + postingIndex) % tracks.length];
      const applicants = (specification.cases ?? []).map((entry, position) => {
        const scenario = typeof entry === "string" ? { is: entry } : entry;
        const candidate = specification.pool
          ? poolUsers.candidate[position % poolUsers.candidate.length]
          : position < 4
            ? users.candidate[(position + index) % 4]
            : poolUsers.candidate[(position + 4 * index) % poolUsers.candidate.length];
        const application = id("application", posting, candidate.id);
        return {
          ...scenario,
          position,
          candidate,
          application,
          recordStatus: hasInterview(scenario.is)
            ? recruitmentRecordStatus(postingIndex, position, index)
            : "none",
        };
      });
      plans.push({
        recruiter,
        index,
        postingIndex,
        posting,
        specification,
        track,
        applicants,
        hasPdf: true,
        title: `${track.title} at ${companies[index]}`,
        level: levelsForDemo[(index + postingIndex) % levelsForDemo.length],
        location: locations[(index + postingIndex) % locations.length],
      });
    }
  }
  // Small employers: one open posting each, with a couple of applicants.
  for (const [p, recruiter] of poolUsers.recruiter.entries()) {
    const posting = id("posting", recruiter.id, 0);
    const track = tracks[p % tracks.length];
    const scenarios = p % 4 === 0 ? ["pending", "screenRejected", "eligible"] : ["pending", "screenRejected"];
    const applicants = scenarios.map((is, position) => {
      const candidate = poolUsers.candidate[(p + 1 + position * 5) % poolUsers.candidate.length];
      return {
        is,
        position,
        candidate,
        application: id("application", posting, candidate.id),
        recordStatus: "none",
      };
    });
    plans.push({
      recruiter,
      index: 4 + p,
      postingIndex: 0,
      posting,
      specification: { suffix: "", status: "open", slots: 3, submitted: true, small: true },
      track,
      applicants,
      hasPdf: true,
      title: `${track.title} at ${poolCompanies[p]}`,
      level: levelsForDemo[p % levelsForDemo.length],
      location: locations[p % locations.length],
      pool: p,
    });
  }
  return plans;
}

const videoEvents = [
  {
    type: "LOOKING_AWAY",
    start_ms: 42_000,
    end_ms: 47_500,
    description: "The candidate looked away from the screen for about five seconds.",
    evidence: "Gaze directed off-screen to the left while answering question 2.",
  },
  {
    type: "PHONE_USAGE",
    start_ms: 131_000,
    end_ms: 139_000,
    description: "A phone was briefly visible in the candidate's hand.",
    evidence: "A handheld device appears near the lower edge of the frame.",
  },
  {
    type: "OTHER",
    start_ms: 201_000,
    end_ms: null,
    description: "Background noise suggests another person in the room.",
    evidence: "A second voice is audible but not visible.",
  },
];

function finalDecisionExtras(add, time, plan, applicant, interviewId, session) {
  const { recruiter, postingIndex, index, specification } = plan;
  const strong = applicant.position % 2 === 0;
  if (specification.advice && session.outcome !== "withheld") {
    add("application_ai_advice", {
      application_id: applicant.application,
      verdict: strong && (session.overall ?? 0) >= 60 ? "hire" : "no_hire",
      confidence: strong ? 0.82 : 0.64,
      summary: strong
        ? "Consistent, concrete answers with clear verification steps. The evidence supports moving forward."
        : "Reasonable instincts, but several answers lacked specifics and a verification plan.",
      strengths: strong
        ? ["Explains trade-offs with examples", "Verifies changes with tests and metrics"]
        : ["Stays calm and structured"],
      concerns: strong ? [] : ["Answers stay generic", "No clear success criterion"],
      explanation_source: applicant.position % 3 === 1 ? "scores" : "model",
      decision_model: "clef",
      created_at: time(-2 * hour),
    });
  }
  // The Recruiter asked for an analysis of the recording: a result, a provider failure, a timeout, and a
  // recording that could not be read.
  let analysis = null;
  const analysed =
    ([7, 9].includes(postingIndex) && applicant.position === 0) || (postingIndex === 13 && applicant.position < 2);
  if (applicant.recordStatus === "ready" && analysed) {
    analysis = {
      status: "succeeded",
      summary:
        postingIndex === 7
          ? "Mostly attentive. Three short moments may need a look: looking away, a phone, and another voice."
          : "No integrity concerns were observed in the recording.",
      events: postingIndex === 7 ? videoEvents : [],
    };
  } else if (applicant.recordStatus === "ready" && postingIndex === 4) {
    analysis = index === 0
      ? { status: "failed", failure: "provider", attempts: 3 }
      : { status: "failed", failure: "timeout", attempts: 1 };
  } else if (applicant.recordStatus === "ready" && postingIndex === 13 && applicant.position === 3) {
    // The analyzer could not read this recording.
    analysis = { status: "failed", failure: "recording", attempts: 1 };
  }
  if (!analysis && applicant.recordStatus === "ready" && specification.suffix?.includes("Capacity full") && applicant.position === 0) {
    analysis = { status: "running" };
  } else if (!analysis && applicant.recordStatus === "ready" && specification.suffix?.includes("Capacity full") && applicant.position === 1) {
    analysis = { status: "queued" };
  }
  if (analysis) {
    const requested = time(analysis.status === "queued" || analysis.status === "running" ? -5 * 60_000 : -3 * hour);
    const open = analysis.status === "queued" || analysis.status === "running";
    const succeeded = analysis.status === "succeeded";
    add("application_video_analyses", {
      application_id: applicant.application,
      interview_id: interviewId,
      status: analysis.status,
      requested_by: recruiter.id,
      attempts: analysis.attempts ?? 1,
      operation_url: analysis.status === "running" ? "demo://operations/video-analysis" : null,
      summary: analysis.summary ?? null,
      events: JSON.stringify(analysis.events ?? []),
      usage: succeeded
        ? JSON.stringify({ video_seconds: 1_320, contextualization_tokens: 52_000, input_tokens: 3_100, output_tokens: 640 })
        : null,
      failure_reason: analysis.failure ?? null,
      requested_at: requested,
      started_at: analysis.status === "queued" ? null : new Date(requested.getTime() + 20_000),
      finished_at: open ? null : new Date(requested.getTime() + 6 * 60_000),
      updated_at: new Date(requested.getTime() + (open ? 30_000 : 6 * 60_000)),
    });
    if (succeeded) {
      add("recruiter_access_audit", {
        id: id("access", interviewId, "video_analysis_view"),
        recruiter_id: recruiter.id,
        application_id: applicant.application,
        interview_id: interviewId,
        action: "video_analysis_view",
        created_at: time(-2 * hour),
      });
    }
  }
}

export function applicationFixtures(add, time, plan, data) {
  const { posting, recruiter, index, postingIndex, specification, applicants } = plan;
  const { bank, guideline, avatar, voice, weights } = data;
  const ago = (specification.ago ?? 0) * day;
  let completedInterviews = 0;
  for (const applicant of applicants) {
    const { position, candidate, application, is: scenario } = applicant;
    const status = applicationStates[scenario];
    const interviewed = hasInterview(scenario);
    const hasDeadline = interviewed || ["eligible", "expired"].includes(scenario);
    const deadlineAt =
      scenario === "eligible" || (scenario === "interviewed" && ![7, 13].includes(postingIndex))
        ? 18 * hour
        : -10 * hour;
    const decision = ["approved", "finalRejected", "screenRejected", "expired"].includes(scenario);
    add("applications", {
      id: application,
      job_posting_id: posting,
      candidate_id: candidate.id,
      status,
      reject_reason: applicationReasons[scenario] ?? null,
      cv_path: cvKey(application),
      interview_deadline: hasDeadline ? time(deadlineAt - ago) : null,
      interview_reminder_sent_at: scenario === "expired" ? time(deadlineAt - ago - 3 * hour) : null,
      created_at: time(-3 * day - ago + position * hour),
      updated_at: time(-4 * hour - ago),
      decided_at: decision ? time(-4 * hour - ago) : null,
    });
    if (scenario === "eligible") {
      add("interview_setups", {
        id: id("setup", application),
        type: "recruitment",
        role_profile_id: null,
        application_id: application,
        avatar_id: null,
        voice_id: null,
        environment: interviewRoom,
      });
    }
    if (!interviewed) continue;
    completedInterviews++;
    const interviewId = id("recruitment", application);
    const offset = (position * 3) % Math.max(1, bank.length - 8);
    const session = appendInterview(add, {
      interviewId,
      type: "recruitment",
      reference: application,
      avatar,
      voice,
      guideline,
      started: time((deadlineAt === 18 * hour ? -5 : -13) * hour - ago - position * 32 * 60_000),
      bank: bank.slice(offset, offset + 8),
      pool: bank,
      weights,
      recordStatus: applicant.recordStatus,
      grade: applicant.grade ?? (position % 2 === 0 ? "strong" : "developing"),
      script: applicant.script,
      endReason: applicant.endReason,
      durationMinutes: specification.duration ?? 30,
      adaptive: true,
      environment: (position + index) % 2 ? "silicon-valley-3d" : "executive-3d",
      reverse:
        (applicant.endReason ?? "completed") === "completed" && !plan.pool
          ? reverseExchanges(recruiter, position + postingIndex)
          : [],
    });
    if (postingIndex === 7 || postingIndex === 9) {
      const action =
        applicant.recordStatus === "ready" && position === 0 ? "recording_view" : "transcript_view";
      add("recruiter_access_audit", {
        id: id("access", interviewId, action),
        recruiter_id: recruiter.id,
        application_id: application,
        interview_id: interviewId,
        action,
        created_at: time(-3 * hour - ago),
      });
    }
    finalDecisionExtras(add, time, plan, applicant, interviewId, session);
  }
  return completedInterviews;
}

const slotPrice = 5;

export function recruitmentFixtures(add, transaction, time, catalog) {
  const { levelId, topicId, metrics, guideline } = catalog;
  const metricWeights = [30, 20, 25, 15, 10];
  const weights = metrics.map((metric, metricIndex) => ({
    id: metric.id,
    weight: metricWeights[metricIndex],
  }));
  const rubrics = new Map();
  const reusableBanks = new Map();
  const plans = recruitmentPlan();
  for (const [index, recruiter] of users.recruiter.slice(0, 4).entries()) {
    const rubric = recruiterRubric(add, recruiter, metrics, time);
    rubrics.set(recruiter, rubric);
    reusableBanks.set(
      recruiter,
      reusableQuestionBankFixtures(add, recruiter, rubric, levelId, time, topicId, index === 1),
    );
    knowledgeFixtures(add, recruiter, index, time);
    gradeBands(add, recruiter, index, time);
  }
  for (const recruiter of poolUsers.recruiter) rubrics.set(recruiter, recruiterRubric(add, recruiter, metrics, time));
  for (const plan of plans) {
    const { recruiter, index, postingIndex, specification, posting, track, title } = plan;
    const rubric = rubrics.get(recruiter);
    const avatar =
      plan.pool !== undefined ? poolAvatar(recruiter) : ownAvatar(recruiter, index === 2 ? 1 : 0).id;
    const voice = voices[index % voices.length];
    const ago = (specification.ago ?? 0) * day;
    const jd = jdFixture(add, posting, track, levelId.get(plan.level), true, plan.hasPdf);
    const at = time(-(12 - postingIndex / 2 + (index % 4)) * day - ago - (plan.pool ?? 0) * 6 * hour);
    const fundedAt = specification.slots ? time(-4 * day + postingIndex * hour - ago) : null;
    let bank = [];
    let targetQuestionCount = 20;
    if (postingIndex === 0 && plan.pool === undefined) {
      // Hybrid draft demo: 9 questions ready out of a soft Question Pool Target of 15 (6 imported from Bank + 3 custom).
      targetQuestionCount = 15;
      const reusableBank = reusableBanks.get(recruiter);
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
          difficulty: src.difficulty,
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
          difficulty: "medium",
        };
        add("core_questions", q);
        bank.push({ ...q, criteria: rubric.criteria });
      }
    } else if (specification.bank !== false) {
      bank = questionBank(add, jd, track, [rubric], null, (question, n) => ({
        ...question,
        // The approved explanation the interviewer gives when a Candidate asks to clarify.
        clarification:
          n % 6 === 0
            ? `Think of one concrete ${track.tool} change you made and how you checked that it worked.`
            : null,
        admin_comment:
          specification.comments && n < 2
            ? n === 0
              ? "Too close to the next question. Make it about a different failure."
              : "Add what a strong answer must mention."
            : null,
        admin_commented_at: specification.comments && n < 2 ? time(-2 * day) : null,
      }));
    }
    const submissions =
      specification.submissions ?? (specification.submitted || specification.status === "rejected" ? 1 : 0);
    // Every submission accepts the policy: the first an hour after the draft, a second one after the rejection.
    let policyAcceptedAt = null;
    if (submissions > 0) policyAcceptedAt = submissions > 1 ? time(-1 * day) : new Date(at.getTime() + hour);
    add("job_postings", {
      id: posting,
      title,
      jd_id: jd,
      recruiter_id: recruiter.id,
      status: specification.status,
      review_submitted: specification.submitted ?? false,
      review_withdrawn_at: specification.withdrawn ? time(-1 * day) : null,
      submission_count: submissions,
      last_reject_reason: specification.lastRejection ?? specification.rejection ?? null,
      target_question_count: targetQuestionCount,
      interview_slot: specification.slots ?? null,
      interview_slot_price: specification.slots ? slotPrice : null,
      required_avatar_id: avatar,
      required_voice_id: voice.id,
      reject_reason: specification.rejection ?? null,
      // Only an active rejection cites rules; an earlier one is in posting_moderation_decisions.
      reject_rule_ids: specification.status === "rejected" ? specification.rejectedRules : [],
      policy_accepted_at: policyAcceptedAt,
      policy_accepted_version: policyAcceptedAt ? policyVersion : null,
      location: plan.location,
      employment_type: index % 5 === 3 ? "contract" : "full_time",
      salary_min: 18000000 + 1500000 * postingIndex,
      salary_max: 30000000 + 2100000 * postingIndex,
      salary_currency: "VND",
      interview_duration: specification.duration ?? 30,
      published_at: fundedAt,
      created_at: at,
      updated_at: specification.withdrawn || specification.comments ? time(-1 * day) : (fundedAt ?? at),
    });
    if (specification.rejectedRules)
      add("posting_moderation_decisions", {
        id: id("moderation-decision", posting, 1),
        job_posting_id: posting,
        admin_id: users.admin[index % users.admin.length].id,
        decision: "rejected",
        rule_ids: specification.rejectedRules,
        reason: specification.rejection ?? specification.lastRejection,
        policy_version: policyVersion,
        submission_count: 1,
        // After the Admin's question comments, and before a second submission.
        created_at: time(-2 * day + hour),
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
        specification.slots * slotPrice,
        `Interview capacity of job posting ${posting}: ${title}, ${specification.slots} slots`,
        fundedAt,
      );
    }
    if (specification.goal) {
      add("recruiter_goals", {
        job_posting_id: posting,
        recruiter_id: recruiter.id,
        target_hires: specification.pool ? 3 : 1 + (postingIndex % 2),
        target_deadline: time((specification.status === "closed" ? -20 : 21) * day).toISOString().slice(0, 10),
        min_score_threshold: 70 + 5 * (index % 3),
        target_applications: specification.pool ? 25 : 6,
        target_interviewed: specification.pool ? 8 : 3,
        target_qualified: specification.pool ? 4 : 2,
        created_at: at,
        updated_at: at,
      });
    }
    const used = applicationFixtures(add, time, plan, { bank, guideline, avatar, voice, weights });
    if (specification.status === "closed" && specification.slots > used) {
      const unused = specification.slots - used;
      transaction(
        `refund/${posting}`,
        "system",
        recruiter.id,
        unused * slotPrice,
        `Refund of unused interview capacity of job posting ${posting}: ${title}, ${unused} slots`,
        time(-3 * hour - ago),
      );
    }
  }
}

// Custom colours for grade ranges, for two Recruiters; the others keep the built-in bands.
function gradeBands(add, recruiter, index, time) {
  const sets = [
    [
      { up_to: 40, label: "Not yet", color: "#b91c1c" },
      { up_to: 60, label: "Borderline", color: "#ea580c" },
      { up_to: 80, label: "Good", color: "#65a30d" },
      { up_to: 100, label: "Excellent", color: "#15803d" },
    ],
    [
      { up_to: 55, label: "Below bar", color: "#dc2626" },
      { up_to: 100, label: "Meets bar", color: "#2563eb" },
    ],
  ];
  if (index >= sets.length) return;
  add("recruiter_grade_bands", {
    user_id: recruiter.id,
    bands: JSON.stringify(sets[index]),
    updated_at: time(-9 * day),
  });
}

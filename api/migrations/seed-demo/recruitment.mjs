import { id, hour, day, cvKey } from "./core.mjs";
import { users, companies } from "./accounts.mjs";
import { voices, tracks, levelsForDemo, locations, interviewRoom } from "./catalog.mjs";
import { ownAvatar } from "./avatars.mjs";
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
  finalRejected:
    "Strong fundamentals. The panel needed a more detailed verification plan.",
  screenRejected:
    "The CV does not show the required experience for this posting.",
  expired: "The 24-hour interview window expired.",
};

export function applicationFixtures(add, time, data) {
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
        environment: interviewRoom,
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

export function recruitmentRecordStatus(postingIndex, position, recruiterIndex) {
  if (postingIndex === 9 && position === 0) return "ready";
  if (postingIndex === 9 && position === 1) return "deleted";
  if (postingIndex === 7) return position === 0 ? "ready" : "failed";
  if (postingIndex === 4 && recruiterIndex % 2 === 0) return "ready";
  return "none";
}

export function recruitmentFixtures(add, transaction, time, catalog) {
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

import { createHash } from "node:crypto";
import { SeedError, id, recordKey } from "./core.mjs";

// What happened to each assigned question, in position order:
//   answer      a core turn with an answer (grade strong, developing or weak), optionally a follow-up turn
//   skip        a core turn the Candidate skipped on purpose: scored 0
//   unanswered  delivered, no turn: the session ended while the Candidate was on it
//   sttFailed   delivered, no turn, and its recording could not be transcribed
//   notReached  never delivered
// A step is a string or { do, grade, followUp, clarify, mode, choice }.
//
// Scoring mirrors evaluation/service: skipped questions count 0; unanswered and unreached questions count 0
// when the Candidate left or the session stopped early, and are left out when time ran out or the session was
// abandoned. An abandoned recruitment session with questions left out is withheld (partial_session). A
// weighted metric no scored question covers withholds the overall (missing_metric_coverage).
const steps = ["easy", "medium", "hard"];
const answers = {
  strong: (question) => question.expected_answer,
  developing: () =>
    "I would reproduce the issue in a small example before choosing an approach.",
  weak: () => "I am not sure. I would probably search for an example online first.",
};
const feedbacks = {
  strong: "Concrete and directly relevant.",
  developing: "Explain how you would verify the result.",
  weak: "Name a specific technique and say what it would show.",
};
const criterionFeedbacks = {
  strong: [
    "Covers the core mechanism accurately with clear, concrete steps.",
    "Identifies the likely cause and explains a sound fix.",
    "Addresses trade-offs and explains how to prevent regressions.",
    "Presents the reasoning in a clear, logical order.",
    "Stays grounded in the specific scenario described.",
  ],
  developing: [
    "Starts by reproducing the issue, but gives no next steps to narrow down the cause.",
    "Reproducing is a reasonable start, yet no likely root cause or concrete fix is named.",
    "Does not explain how to check side effects or prevent the issue from recurring.",
    "Covers only a single action, so there is no clear sequence of steps.",
    "The approach stays generic instead of addressing the specific scenario asked.",
  ],
  weak: [
    "Does not outline a structured way to diagnose or approach the problem.",
    "Gives no candidate cause, technique, or fix to investigate.",
    "Omits any discussion of risks, side effects, or verification.",
    "Offers no concrete steps or technical reasoning to evaluate.",
    "Does not engage with the details of the scenario.",
  ],
};
const signals = { strong: "strong", developing: "adequate", weak: "weak" };

function points(grade, max, index) {
  if (grade === "strong") return max - Number(max >= 4 && index % 3 === 1);
  if (grade === "developing") return Math.floor(max * 0.7);
  return Math.floor(max * 0.3);
}

function normalizeStep(step, defaults) {
  const value = typeof step === "string" ? { do: step } : { ...step };
  return { grade: defaults.grade, ...value };
}

export function appendInterview(add, data) {
  const {
    interviewId,
    reference,
    avatar,
    voice,
    guideline,
    started,
    bank,
    weights,
    grade = "strong",
    recordStatus = "none",
    focus = null,
    environment = "executive-3d",
    adaptive = false,
    pool = bank,
    reverse = [],
    injection = false,
    evaluation = "completed",
    durationMinutes = 22,
  } = data;
  const isPractice = data.type === "practice";
  const endReason = data.endReason ?? "completed";
  const script = (data.script ?? bank.map(() => "answer")).map((step) =>
    normalizeStep(step, { grade }),
  );
  if (script.length !== bank.length)
    throw new SeedError("A demo interview script must cover every question.");
  const zeroUnanswered = ["left", "stopped_early"].includes(endReason);
  // Nothing answered: the overall is withheld (no_answers) before any question is graded.
  const noAnswers = !script.some((step) => step.do === "answer");

  const used = new Set(bank.map(({ id }) => id));
  const metricScores = new Map(weights.map(({ id }) => [id, []]));
  let clock = started.getTime() + 60_000;
  let turnPosition = 0;
  let step = "medium";
  let previousSignal = null;
  let answered = 0;
  let assigned = 0;
  let scored = 0;
  let lastActivity = clock;
  for (const [index, planned] of bank.entries()) {
    const position = index + 1;
    const action = script[index];
    // The adaptive decision for this position, taken when the previous core question ended.
    let asked = planned;
    let difficultyStep = null;
    let choiceReason = null;
    if (adaptive && index > 0 && previousSignal !== null) {
      const want =
        previousSignal === "strong"
          ? Math.min(steps.indexOf(step) + 1, 2)
          : ["weak", "off_focus"].includes(previousSignal)
            ? Math.max(steps.indexOf(step) - 1, 0)
            : steps.indexOf(step);
      const moved = steps[want] !== step;
      step = steps[want];
      difficultyStep = step;
      choiceReason = action.choice ?? (moved ? (previousSignal === "strong" ? "harder" : "easier") : "hold");
      if (moved && !action.choice) {
        const variant = pool.find(
          (candidate) =>
            !used.has(candidate.id) &&
            candidate.rubric_id === planned.rubric_id &&
            candidate.difficulty === step,
        );
        if (variant) {
          used.add(variant.id);
          asked = variant;
        } else {
          choiceReason = "no_variant";
        }
      }
    }
    const delivered = action.do !== "notReached";
    const askedAt = delivered ? new Date(clock) : null;
    let signal = null;
    let signalSource = null;
    let earned = 0;
    let total = 0;
    let questionScored = false;
    const hasTurn = ["answer", "skip"].includes(action.do);
    let coreTurn = null;
    // A failed transcription is the system's fault and never a zero; it is left out of the score.
    const zero =
      !noAnswers &&
      (action.do === "skip" || (zeroUnanswered && ["unanswered", "notReached"].includes(action.do)));
    if (hasTurn) {
      turnPosition++;
      coreTurn = turnPosition;
      const answeredAt = new Date(clock + 55_000);
      const isAnswer = action.do === "answer";
      if (isAnswer) answered++;
      const answer = isAnswer ? answers[action.grade](asked) : null;
      add("conversation_turns", {
        id: id("turn", interviewId, turnPosition),
        interview_id: interviewId,
        position: turnPosition,
        kind: "core",
        question: asked.content,
        answer,
        asked_at: askedAt,
        answered_at: answeredAt,
        feedback: isAnswer && evaluation === "completed" ? feedbacks[action.grade] : null,
        skipped: !isAnswer,
      });
      telemetry(add, interviewId, turnPosition, action, answer, answeredAt);
      if (isPractice && action.clarify?.length) {
        add("interview_clarifications", {
          interview_id: interviewId,
          position: turnPosition,
          texts: action.clarify,
          updated_at: new Date(clock + 20_000),
        });
      }
      clock = answeredAt.getTime();
      if (isAnswer && action.followUp !== false && (action.followUp || index === 0)) {
        turnPosition++;
        const followAnswer =
          action.grade === "weak"
            ? "I would ask a teammate to review it."
            : "I would run a focused regression test and check the relevant metric after rollout.";
        add("conversation_turns", {
          id: id("turn", interviewId, turnPosition),
          interview_id: interviewId,
          position: turnPosition,
          kind: "follow_up",
          question: "What would you verify before shipping that change?",
          answer: followAnswer,
          asked_at: new Date(clock + 5_000),
          answered_at: new Date(clock + 34_000),
          feedback: null,
          skipped: false,
        });
        telemetry(add, interviewId, turnPosition, { mode: action.mode }, followAnswer, new Date(clock + 34_000));
        clock += 34_000;
      }
      signal = isAnswer ? signals[action.grade] : "weak";
      signalSource = isAnswer ? "model" : "skip";
      if (action.offFocus) signal = "off_focus";
      lastActivity = clock;
    }
    if (evaluation === "completed" && !noAnswers && (action.do === "answer" || zero)) {
      questionScored = true;
      const byMetric = new Map();
      for (const [criterionIndex, criterion] of asked.criteria.entries()) {
        const got = zero ? 0 : points(action.grade, criterion.max_points, index);
        earned += got;
        total += criterion.max_points;
        const metric = byMetric.get(criterion.metric_id) ?? { earned: 0, max: 0 };
        metric.earned += got;
        metric.max += criterion.max_points;
        byMetric.set(criterion.metric_id, metric);
        const explanations = criterionFeedbacks[action.grade];
        add("interview_criterion_scores", {
          interview_id: interviewId,
          question_position: position,
          rubric_criterion_id: criterion.id,
          points: got,
          evidence: got ? answers[action.grade](asked) : null,
          evidence_turn_position: got ? coreTurn : null,
          feedback: zero
            ? "No answer was given to this question."
            : explanations[criterionIndex % explanations.length],
        });
      }
      for (const [metric, value] of byMetric)
        metricScores.get(metric)?.push((100 * value.earned) / value.max);
    }
    // The Roadmap counts every answered, skipped or shown-but-unanswered question of an evaluated practice
    // session, except one whose recording failed (roadmap catch-up applies the same rule).
    if (
      isPractice &&
      asked.roadmap_item_id &&
      evaluation === "completed" &&
      !injection &&
      (questionScored || ["skip", "unanswered"].includes(action.do))
    ) {
      add("roadmap_assessments", {
        id: id("assessment", interviewId, position),
        roadmap_item_id: asked.roadmap_item_id,
        interview_id: interviewId,
        question_position: position,
        created_at: started,
      });
    }
    if (delivered) assigned++;
    if (questionScored) scored++;
    add("interview_questions", {
      interview_id: interviewId,
      position,
      core_question_id: asked.id,
      planned_core_question_id: planned.id,
      spoken_text: delivered ? asked.content : null,
      asked_at: askedAt,
      score: questionScored && total ? (100 * earned) / total : null,
      stt_failed_at: action.do === "sttFailed" ? new Date(clock + 50_000) : null,
      signal: adaptive ? signal : null,
      signal_source: adaptive ? signalSource : null,
      difficulty_step: difficultyStep,
      choice_reason: choiceReason,
    });
    if (delivered) clock += 35_000;
    previousSignal = adaptive && hasTurn ? signal : null;
  }

  const finished = new Date(
    endReason === "timed_out"
      ? started.getTime() + durationMinutes * 60_000
      : endReason === "abandoned"
        ? lastActivity + 15 * 60_000
        : Math.max(clock + 60_000 + (reverse.length ? 4 * 60_000 : 0), started.getTime() + 4 * 60_000),
  );
  const assignedQuestions = bank.length;
  const partialSession = scored < assignedQuestions;
  let outcome = null;
  let withheld = null;
  let overall = null;
  if (evaluation === "completed") {
    const covered = weights.filter(({ id }) => metricScores.get(id).length);
    if (!answered) withheld = "no_answers";
    else if (covered.length < weights.length) withheld = "missing_metric_coverage";
    else if (partialSession && !isPractice && endReason === "abandoned") withheld = "partial_session";
    outcome = withheld ? "withheld" : partialSession ? "partial" : "complete";
    let weightedSum = 0;
    let sumOfWeights = 0;
    for (const metric of weights) {
      const values = metricScores.get(metric.id);
      const score = values.length
        ? Math.round((100 * values.reduce((a, b) => a + b, 0)) / values.length) / 100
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
        question_count: values.length,
        evidence: values.length ? "Evidence from the scored responses and their examples." : null,
      });
    }
    if (!withheld) overall = Math.round((100 * weightedSum) / sumOfWeights) / 100;
  }

  const hasConsent = recordStatus !== "none";
  const reverseStart = reverse.length ? new Date(finished.getTime() - 3 * 60_000) : null;
  for (const [index, exchange] of reverse.entries()) {
    const created = new Date(reverseStart.getTime() + index * 50_000);
    const replied = exchange.source ? new Date(created.getTime() + 6_000) : null;
    add("interview_reverse_exchanges", {
      interview_id: interviewId,
      seq: index + 1,
      question: exchange.question,
      reply: exchange.reply ?? null,
      reply_source: exchange.source ?? null,
      fixed_reason: exchange.fixedReason ?? null,
      citations: JSON.stringify(exchange.citations ?? []),
      created_at: created,
      replied_at: replied,
    });
  }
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
    end_reason: endReason,
    evaluation_status: evaluation,
    feedback:
      overall !== null
        ? "Clear initial approach. Explain the success criterion and connect each example to the observed result."
        : null,
    score: overall,
    score_outcome: outcome,
    score_withheld_reason: withheld,
    evaluation_attempts: evaluation === "failed" ? 3 : 1,
    injection_flagged: injection,
    record_status: recordStatus,
    record_path: recordStatus === "ready" ? recordKey(interviewId) : null,
    record_etag: recordStatus === "ready" ? recordingETag : null,
    recording_consent_version: hasConsent ? "demo-v1" : null,
    recording_consented_at: hasConsent ? started : null,
    recording_started_at: hasConsent ? new Date(started.getTime() + 5_000) : null,
    reverse_invited_at: reverseStart,
    environment,
    focus_item_id: focus,
  });
  return { finished, outcome, overall, assigned: assignedQuestions };
}

// The numbers the room keeps for one confirmed or skipped turn. Fairness boundary: never shown to Recruiters.
function telemetry(add, interviewId, position, action, answer, at) {
  const skipped = action.do === "skip";
  const words = answer ? answer.split(/\s+/).length : 0;
  add("turn_telemetry", {
    interview_id: interviewId,
    position,
    input_mode: skipped ? "skipped" : (action.mode ?? "voice"),
    speaking_duration_ms: skipped ? null : words * 420,
    client_thinking_ms: skipped ? null : 2_500 + (position % 4) * 1_800,
    retake_count: action.retakes ?? 0,
    replace_count: action.retakes ? 1 : 0,
    append_count: position % 5 === 0 ? 1 : 0,
    repeat_count: action.clarify?.length ? 1 : 0,
    nudge_count: action.grade === "weak" ? 1 : 0,
    low_confidence: action.grade === "weak",
    was_held: position % 6 === 0,
    had_reconnect: Boolean(action.reconnect),
    word_count: words,
    created_at: at,
  });
}

// A two-second, video-only synthetic clip. Its exact bytes keep the S3 ETag
// stable for replaying the recruitment recording fixture after a DB reset.
export const sampleRecording = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAMGEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1OsggLw7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECfQAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAnvIargkLCBoLqBWpqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMi4wMDAwMDAwMDAAH0O2dUFz54EAo9GBAACA8AUAnQEqoABaAABHCIWFiIWEiAICAnWqA/gCBpoT4Iaqk13EOqpNdxDqqTXcQ6qk13EOqpNdxBgA/v7W8H/ziWOp3d2f/zYFc1z7mgCjmIEApwARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQFNABECAAUQrAAYABhYL/QACICBAAAAo5iBAfQAEQIABRCsABgAGFgv9AAIgIEAAACjmIECmwARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQNBABECAAUQrAAYABhYL/QACICBAAAAo5iBA+gAEQIABRCsABgAGFgv9AAIgIEAAACjl4EEjwDxAQAFEBAUYABhYL/QACICBAAAo5iBBTUAEQIABRCsABgAGFgv9AAIgIEAAACjmIEF3AARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQaDABECAAUQrAAYABhYL/QACICBAAAAo5iBBykAEQIABRCsABgAGFgv9AAIgIEAAAAcU7trkbuPs4EAt4r3gQHxggF38IED",
  "base64",
);
export const recordingETag =
  '"' + createHash("md5").update(sampleRecording).digest("hex") + '"';

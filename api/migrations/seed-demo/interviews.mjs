import { createHash } from "node:crypto";
import { SeedError, id, recordKey } from "./core.mjs";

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

// A two-second, video-only synthetic clip. Its exact bytes keep the S3 ETag
// stable for replaying the recruitment recording fixture after a DB reset.
export const sampleRecording = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAMGEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1OsggLw7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECfQAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAnvIargkLCBoLqBWpqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMi4wMDAwMDAwMDAAH0O2dUFz54EAo9GBAACA8AUAnQEqoABaAABHCIWFiIWEiAICAnWqA/gCBpoT4Iaqk13EOqpNdxDqqTXcQ6qk13EOqpNdxBgA/v7W8H/ziWOp3d2f/zYFc1z7mgCjmIEApwARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQFNABECAAUQrAAYABhYL/QACICBAAAAo5iBAfQAEQIABRCsABgAGFgv9AAIgIEAAACjmIECmwARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQNBABECAAUQrAAYABhYL/QACICBAAAAo5iBA+gAEQIABRCsABgAGFgv9AAIgIEAAACjl4EEjwDxAQAFEBAUYABhYL/QACICBAAAo5iBBTUAEQIABRCsABgAGFgv9AAIgIEAAACjmIEF3AARAgAFEKwAGAAYWC/0AAiAgQAAAKOYgQaDABECAAUQrAAYABhYL/QACICBAAAAo5iBBykAEQIABRCsABgAGFgv9AAIgIEAAAAcU7trkbuPs4EAt4r3gQHxggF38IED",
  "base64",
);
export const recordingETag =
  '"' + createHash("md5").update(sampleRecording).digest("hex") + '"';

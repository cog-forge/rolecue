import { id, hour, day, jdKey } from "./core.mjs";
import { users } from "./accounts.mjs";
import { voices, tracks, questionPrompts, recruiterQuestionPrompts, recruitmentBankSize, levelsForDemo, interviewRoom } from "./catalog.mjs";
import { ownAvatar } from "./avatars.mjs";
import { appendInterview } from "./interviews.mjs";

export function jdFixture(add, reference, track, level, rich, hasPdf = false) {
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

export function questionBank(add, jdId, track, rubrics, topics = null) {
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

export function practiceFixtures(add, transaction, time, catalog) {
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
        environment: interviewRoom,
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

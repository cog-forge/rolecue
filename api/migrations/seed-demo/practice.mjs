import { id, hour, day, jdKey } from "./core.mjs";
import { users } from "./accounts.mjs";
import { voices, tracks, questionPrompts, recruiterQuestionPrompts, answerGuides, recruitmentBankSize, levelsForDemo, interviewRoom } from "./catalog.mjs";
import { ownAvatar } from "./avatars.mjs";
import { appendInterview } from "./interviews.mjs";

export function jdFixture(add, reference, track, level, rich, hasPdf = false, roleProfile = false) {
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
      const kind = requirementKinds[index % requirementKinds.length];
      add("requirements", {
        id: id("requirement", jdId, index),
        jd_id: jdId,
        // A Role Profile target is a proficiency level; a posting's is the kind of requirement.
        target: roleProfile ? (index < 2 ? "Proficient" : "Familiar") : "technology",
        name: tool,
        type: index < 2 ? "required" : "preferred",
        kind,
        // The Role Profile schema accepts a category on skills only and rejects the whole profile otherwise.
        category:
          kind === "skill"
            ? requirementCategories[(index + [...jdId].reduce((sum, char) => sum + char.charCodeAt(0), 0)) % requirementCategories.length]
            : null,
        evidence_text: `${topic} using ${tool}`,
      });
    }
  }
  return jdId;
}

const difficulties = ["easy", "medium", "hard"];
// A JD lists skills and domain knowledge besides technologies; the skills cover every category the editor offers.
const requirementKinds = ["technology", "skill", "technology", "domain_knowledge", "technology"];
const requirementCategories = ["programming_language", "framework", "database", "tool", "technology", "other"];

// extend(question, n) may add columns to the nth question of the bank (admin comments).
export function questionBank(add, jdId, track, rubrics, topics = null, extend = null) {
  let n = 0;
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
          expected_answer: answerGuides[index](expectedAnswer),
          rubric_id: rubric.id,
          roadmap_item_id: topics?.[topicIndex] ?? null,
          // Spread over the three steps, and differently per topic, so an adaptive swap finds a variant with
          // the same rubric at the next step.
          difficulty: difficulties[(topicIndex + index) % difficulties.length],
        };
        const row = extend ? extend(question, n++) : question;
        add("core_questions", row);
        return { ...row, criteria: rubric.criteria };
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
        index % 2 === 0 ? "failed" : index === 3 ? "generating" : "pending",
        `${track.title} · alternate target`,
      ],
      ["review", "pending", `${track.title} · JD extraction review`],
      ["draft", "pending", `${track.title} · private draft`],
      ...(index === 0 ? [["analyzing", "pending", `${track.title} · analysing JD`]] : []),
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
        true,
      );
      const created = time(-(96 - profileIndex) * day);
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
      add("candidate_goals", {
        role_profile_id: profileId,
        candidate_id: candidate.id,
        weekly_sessions_target: 3 + index,
        target_score: 75 + 5 * index,
        target_date: dateOnly(time((30 + 7 * index) * day)),
        priority_item_ids: [topics[1], topics[3]],
        created_at: time(-60 * day),
        updated_at: time(-6 * day),
      });
      // nam.candidate (index 1) answers everything strongly, so their Roadmap completes.
      const strong = index === 1;
      const practiceCases = practiceScripts(strong, index);
      for (const [sessionIndex, session] of practiceCases.entries()) {
        const interviewId = id("practice", profileId, sessionIndex);
        const spacing = 84 / (practiceCases.length - 1);
        const started = time(-(88 - sessionIndex * spacing) * day - index * hour);
        appendInterview(add, {
          interviewId,
          type: "practice",
          reference: profileId,
          avatar,
          voice,
          guideline,
          started,
          bank: bank.slice(session.topic * 5, session.topic * 5 + session.count),
          pool: bank,
          weights: practiceWeights,
          focus: topics[session.topic],
          adaptive: sessionIndex >= 2,
          environment: sessionIndex % 3 === 1 ? "silicon-valley-3d" : interviewRoom,
          ...session,
        });
        transaction(
          `practice/${interviewId}`,
          candidate.id,
          "system",
          practicePrice,
          `Practice interview ${interviewId}`,
          started,
        );
      }
    }
  }
}

const practicePrice = 5;

function dateOnly(date) {
  return date.toISOString().slice(0, 10);
}

const generalReplies = [
  {
    question: "How is the practice score turned into my Roadmap progress?",
    reply:
      "Each topic looks at your five most recent distinct questions on it. Strong answers there move the topic toward achieved.",
    source: "general",
  },
  {
    question: "What should I focus on before my next session?",
    reply:
      "Pick the topic with the lowest recent score and prepare one concrete example with a measurable result.",
    source: "general",
  },
];

// The practice sessions of one Role Profile, oldest first. Each covers a different end of a session.
function practiceScripts(strong, index) {
  const grade = strong ? "strong" : "developing";
  return [
    { topic: 0, count: 5, grade: "strong", reverse: generalReplies },
    {
      topic: 1,
      count: 5,
      grade,
      script: [
        "answer",
        { do: "answer", clarify: ["In other words: which tool would you pick first, and why?"] },
        { do: "answer", mode: "text" },
        "answer",
        "answer",
      ],
    },
    { topic: 2, count: strong ? 5 : 3, grade: "strong" },
    { topic: 3, count: strong ? 5 : 2, grade: "strong" },
    // Inactivity ended the session: the last questions are left out of the score (partial).
    {
      topic: 1,
      count: 5,
      grade,
      endReason: "abandoned",
      script: ["answer", "answer", "answer", "unanswered", "notReached"],
    },
    // Left before answering anything: no score (no_answers).
    {
      topic: 3,
      count: 3,
      grade: "developing",
      endReason: "left",
      script: ["unanswered", "notReached", "notReached"],
    },
    // Grading failed three times.
    { topic: 3, count: 3, grade: "developing", evaluation: "failed" },
    // Three weak answers in a row end the session early; the rest count 0.
    ...(strong
      ? [{ topic: 0, count: 5, grade: "strong" }]
      : [
          {
            topic: 0,
            count: 5,
            grade: "weak",
            endReason: "stopped_early",
            script: [
              { do: "answer", grade: "weak" },
              { do: "answer", grade: "weak", offFocus: true },
              { do: "skip" },
              "notReached",
              "notReached",
            ],
          },
        ]),
    // A skipped question counts 0; a clarification and a reconnect on the way.
    {
      topic: 2,
      count: 5,
      grade: strong ? "strong" : "developing",
      script: [
        "answer",
        { do: "skip" },
        { do: "answer", clarify: ["Put simply: what would you check first?", "Think of one failing request and trace it."] },
        { do: "answer", reconnect: true, retakes: 1 },
        "answer",
      ],
    },
    // Left after three answers: the open and unreached questions count 0.
    {
      topic: 1,
      count: 5,
      grade,
      endReason: "left",
      script: ["answer", "answer", "answer", "unanswered", "notReached"],
    },
    // One question whose rubric leaves a weighted metric uncovered: no overall.
    { topic: index % 4, count: 1, grade: "strong" },
    // The answer recording of the last question could not be transcribed, then the Candidate left.
    {
      topic: 3,
      count: 4,
      grade,
      endReason: "left",
      injection: index === 2,
      script: ["answer", "answer", "answer", "sttFailed"],
    },
    // The latest sessions: full, strong and on the planned questions, so Roadmap topics reach "achieved" (every
    // topic for nam.candidate, the first one for the others).
    ...(strong ? [0, 1, 2, 3] : [0]).map((topic) => ({ topic, count: 5, grade: "strong", adaptive: false })),
  ];
}

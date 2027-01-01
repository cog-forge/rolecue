import { id } from "./core.mjs";

export const avatarCounts = [3, 3, 2, 1, 0, 3, 2, 2, 2, 0];

// Originals in Bizfly: selected from the bucket after checking each GLB's VRM extension.
export const models = [
  ["Mia", "3bad678c-dba3-4670-8022-35766b060559", "26322"],
  ["Nam", "ae65b36c-2059-4c49-b702-4d2c0b51641d", "28950"],
  ["Hạ", "c5365f1b-b28f-48fc-8770-81df21b11878", "27540"],
  ["Nam Studio", "f8bb3714-d6ec-4c99-bc39-771ae188c771", "28950"],
  ["Minh", "e5f14941-3e69-4746-af62-2dfc47727910", "27540"],
];
export const previewSamples = {
  26322: "previews/056ef56c-a853-551e-bbe7-1b9a6d931a1c.webp",
  28950: "previews/10c20941-a0ec-57c3-9e0d-81e84a86ab1f.webp",
  27540: "previews/2c7c642c-7a60-5b3e-abcd-354078d7a029.webp",
};
export const avatarDesigns = [
  "A patient mentor who asks one practical follow-up at a time.",
  "A technical interviewer who asks for a concrete example and trade-offs.",
  "A friendly hiring manager who keeps questions concise.",
  "A formal reviewer who asks how you would verify your assumptions.",
  "A direct panel interviewer who challenges under-specified answers.",
];
export const listingSpecs = [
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
export const voices = [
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
export const packages = [
  ["Starter", 20, 19000, true],
  ["Practice", 65, 59000, true],
  ["Team", 180, 149000, true],
  ["Studio", 420, 299000, true],
  ["Campus Pilot", 100, 89000, false],
];

export const tracks = [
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
export const questionPrompts = [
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
export const recruiterQuestionPrompts = [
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
// What a strong answer to each prompt above must do, in the same order; the topic line is the reference point.
export const answerGuides = [
  "Explains the idea in plain words with one concrete example.",
  "Names one concrete trade-off, says which side they favour and why, and how they would check it.",
  "Narrows the cause step by step: reproduce, read logs and metrics, then change one thing at a time.",
  "Describes a real situation, what was measured, what changed and the result.",
  "Names a specific test, the failure it catches and why it is worth keeping.",
  "Picks a measurable metric, its baseline and the value that would count as success.",
  "Gives the rollback trigger, the steps and how data stays consistent.",
  "States one assumption, a small prototype that would test it and what result changes the plan.",
  "Checks what changed, compares error logs and metrics, contains the impact before fixing.",
  "Names a specific edge case, its effect and how the design handles it.",
  "Lists the decisions, constraints and failure modes the next engineer needs.",
  "Describes rollout stages, the checks between them and when to stop.",
  "Names the evidence that would change their approach and what they would do instead.",
].map((guide) => (topicAnswer) => `${guide} For this topic: ${topicAnswer}`);

export const recruitmentBankSize = 50;

export const levelsForDemo = ["junior", "mid", "senior", "intern", "lead"];
export const locations = ["Hồ Chí Minh", "Hà Nội", "Đà Nẵng", "Remote"];
export const interviewRoom = "executive-3d";

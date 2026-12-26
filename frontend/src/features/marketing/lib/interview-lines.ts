// What is said in the sample interview on the landing. Interviews are held in English in every language of the app,
// so these lines are not translated; the catalog adds what they mean where that helps.
export const interviewLines = {
  jobDescription: {
    before: "Design payment APIs, ",
    marked: "handle database transactions",
    after: " under heavy load.",
  },
  skills: ["PostgreSQL", "HTTP", "Go"],
  question:
    "Transactions start to hang under heavy load. How would you fix it?",
  answer: "I'd add an index and raise the timeout.",
  followUp: {
    before: "How do you know a ",
    marked: "missing index",
    after: " is the cause?",
  },
  feedback: "You gave a fix, not how you found the cause.",
  betterAnswer:
    "The logs showed two transactions locking each other. I changed the update order, then measured again.",
  firstScore: 62,
  nextScore: 88,
} as const;

/** One question put to three made-up candidates. */
export const recruiterQuestion = "What did you optimise for first?";

export const candidates = [
  {
    id: "mai",
    name: "Cao Tuyết Mai",
    score: 92.5,
    answer:
      "Latency. We measured p99 first, then moved the hot reads to a cache.",
    substance: 1,
    color: "#1c5cc4",
  },
  {
    id: "phuc",
    name: "Lâm Gia Phúc",
    score: 84,
    answer:
      "Throughput. I split the queue so one slow job could not block the rest.",
    substance: 0.72,
    color: "#3a86e0",
  },
  {
    id: "anh",
    name: "Phạm Khánh Anh",
    score: 71.5,
    answer: "I made it fast and easy to scale.",
    substance: 0.42,
    color: "#7ab6f5",
  },
] as const;

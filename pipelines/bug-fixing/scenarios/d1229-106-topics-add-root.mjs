// Question bank Topics settings: recruiters can add their own top-level topics (up to 8 levels deep), and depth-8 rows hide "+".
import { qbankApi } from "./_qbank.mjs";

const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const topics = [
  {
    id: id(1),
    parent_id: null,
    depth: 1,
    slug: "cloud-devops",
    name: "Cloud & DevOps",
    path: "/cloud-devops",
    is_custom: false,
    question_count: 2,
  },
  {
    id: id(2),
    parent_id: null,
    depth: 1,
    slug: "data-ai",
    name: "Data & AI",
    path: "/data-ai",
    is_custom: false,
    question_count: 1,
  },
  {
    id: id(3),
    parent_id: null,
    depth: 1,
    slug: "software-engineering",
    name: "Software Engineering",
    path: "/software-engineering",
    is_custom: false,
    question_count: 21,
  },
  {
    id: id(4),
    parent_id: null,
    depth: 1,
    slug: "company-architecture",
    name: "Company Architecture",
    path: "/company-architecture",
    is_custom: true,
    question_count: 4,
  },
];

export default {
  name: "d1229-106-topics-add-root",
  path: "/recruiter/question-bank/settings?tab=topics",
  viewport: { width: 1280, height: 820 },
  api(u, m, b) {
    if (u.pathname === "/recruiter/question-bank/topics") return { topics };
    return qbankApi(u, m, b);
  },
  selector: "section[aria-labelledby=topics-title]",
};

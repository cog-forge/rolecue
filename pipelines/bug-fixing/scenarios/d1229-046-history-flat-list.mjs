// Candidate interview history filtered to the last 7 days: flat list with dates on every row instead of Today / month headings.
import { id, paged } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const now = new Date();
const isoDaysAgo = (days, hour) => {
  const d = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - days,
    hour,
    30,
    0,
  );
  return d.toISOString();
};
const day = (days) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const items = [
  {
    id: id(1, "a"),
    type: "practice",
    started_at: isoDaysAgo(0, 10),
    completed_at: isoDaysAgo(0, 11),
    evaluation_status: "completed",
    status: "completed",
    score: 84,
    score_outcome: "complete",
    role_profile_title: "Senior Backend Engineer",
    job_posting_title: null,
    application_id: null,
    end_reason: "completed",
  },
  {
    id: id(2, "a"),
    type: "practice",
    started_at: isoDaysAgo(3, 14),
    completed_at: isoDaysAgo(3, 15),
    evaluation_status: "completed",
    status: "completed",
    score: 76.5,
    score_outcome: "complete",
    role_profile_title: "Platform Engineer",
    job_posting_title: null,
    application_id: null,
    end_reason: "completed",
  },
  {
    id: id(3, "a"),
    type: "recruitment",
    started_at: isoDaysAgo(5, 9),
    completed_at: isoDaysAgo(5, 10),
    evaluation_status: "completed",
    status: "completed",
    score: null,
    score_outcome: null,
    role_profile_title: null,
    job_posting_title: "Staff Go Engineer",
    application_id: id(1, "a"),
    end_reason: "completed",
  },
];

export default {
  name: "d1229-046-history-flat-list",
  path: `/history?from=${day(6)}&to=${day(0)}`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(url) {
    if (url.pathname === "/interviews") return paged(items);
  },
  selector: "[aria-label='Your interviews']",
};

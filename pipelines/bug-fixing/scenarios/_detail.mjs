// Application detail and inbox mock. The "CV" is an HTML page from a local server, because a
// headless browser draws no PDF; these pictures are about the page around the frame.
import { createServer } from "node:http";

const files = createServer((_, res) =>
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
    `<body style="font-family:Arial;padding:40px;background:#fff"><h1>Alex Carter — Backend Engineer</h1>
     <p>Sample CV for a screenshot.</p><p>3 years building REST APIs with Go and PostgreSQL.</p>
     <p>Skills: Go, SQL, Docker, AWS, testing, code review.</p></body>`,
  ),
);
await new Promise((done) => files.listen(0, "127.0.0.1", done));
files.unref();

export const postingId = "33333333-3333-4333-8333-333333333333";
export const applicationId = "44444444-4444-4444-8444-000000000001";
const item = (i, name, email) => ({
  id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`,
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer",
  status: "pending",
  submitted_at: "2026-12-10T08:00:00Z",
  candidate: {
    id: `55555555-5555-4555-8555-${String(i).padStart(12, "0")}`,
    name,
    email,
    image: null,
  },
  interview_eligible: false,
  interview_deadline: null,
  reject_reason: null,
  updated_at: "2026-12-11T08:00:00Z",
});
const items = ["Alex Carter", "Sam Rivera", "Jordan Lee", "Taylor Brooks"].map(
  (name, i) =>
    item(i + 1, name, `${name.split(" ")[0].toLowerCase()}@example.com`),
);

export function api(url) {
  if (url.pathname === "/recruiter/applications")
    return { items, pagination: { limit: 20, offset: 0, total: items.length } };
  if (url.pathname.endsWith(`/applications/${applicationId}`))
    return {
      ...items[0],
      job_posting: {
        id: postingId,
        title: "Backend Engineer",
        status: "open",
        interview_slot: 8,
        cv_approvals: 2,
      },
      cv: {
        url: `http://127.0.0.1:${files.address().port}/cv.html`,
        expires_at: "2099-01-01T00:00:00Z",
      },
      interview: null,
      final_review: null,
    };
  if (url.pathname.startsWith("/job-postings") && url.searchParams.has("limit"))
    return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
}

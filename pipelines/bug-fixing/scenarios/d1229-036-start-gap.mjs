// The candidate's own application. The "CV" is an HTML page from a local server, because a headless
// browser draws no PDF.
import { createServer } from "node:http";

const files = createServer((_, res) =>
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
    `<body style="font-family:Arial;padding:32px;background:#fff"><h1>Alex Carter — Backend Engineer</h1>
     <p>Sample CV for a screenshot.</p><p>3 years building REST APIs with Go and PostgreSQL.</p></body>`,
  ),
);
await new Promise((done) => files.listen(0, "127.0.0.1", done));
files.unref();
const id = "77777777-7777-4777-8777-777777777777";

export default {
  name: "d1229-036-start-gap",
  path: `/applications`,
  viewport: { width: 1280, height: 500 },
  selector: "li:has-text('Start interview')",
  wait: 6000,
  user: {
    role: "candidate",
    full_name: "Cam Candidate",
    email: "cam@example.com",
  },
  api(url) {
    const item = (n, title) => ({
      id: `77777777-7777-4777-8777-77777777777${n}`,
      job_posting_id: "33333333-3333-4333-8333-333333333333",
      job_posting_title: title,
      company_name: "Lotus Systems",
      job_posting_location: "Hanoi",
      status: "interview_eligible",
      reject_reason: null,
      interview_deadline: new Date(Date.now() + 86340000).toISOString(),
      can_start_interview: true,
      blocker: null,
      created_at: "2026-12-20T08:00:00Z",
      updated_at: "2026-12-21T08:00:00Z",
    });
    if (url.pathname === "/applications")
      return {
        items: [item(1, "Senior Java Backend Engineer")],
        total: 1,
        page: 1,
        page_size: 10,
      };
    if (url.pathname === `/applications/${id}`)
      return {
        id,
        job_posting_id: "33333333-3333-4333-8333-333333333333",
        job_posting_title: "Senior Java Backend Engineer",
        company_name: "Lotus Systems",
        job_posting_location: "Hanoi",
        status: "pending",
        reject_reason: null,
        interview_deadline: null,
        can_start_interview: false,
        blocker: "awaiting_cv_review",
        created_at: "2026-12-20T08:00:00Z",
        cv: {
          url: `http://127.0.0.1:${files.address().port}/cv.html`,
          expires_at: "2099-01-01T00:00:00Z",
        },
        posting: {
          interview_duration: 30,
          raw_text: "We build reliable APIs in Java.",
          requirements: [],
        },
      };
  },
};

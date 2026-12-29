// CV Inbox: fixes "CV not showing?" grammar and shows global total ("1 of 46") matching the list header.
const postingId = "11111111-1111-4111-8111-111111111111";
const appId = "22222222-2222-4222-8222-222222222222";
const item = {
  id: appId,
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer",
  company_name: "Lotus Systems",
  candidate_id: "33333333-3333-4333-8333-333333333333",
  candidate_name: "Ta Ngoc Lan",
  candidate_email: "lan@example.com",
  status: "pending",
  submitted_at: "2026-12-28T08:00:00Z",
  cv_url: "https://example.com/cv.pdf",
  cv_filename: "cv.pdf",
};

export default {
  name: "d1229-161-cv-inbox-copy-counter",
  path: "/recruiter/applications",
  viewport: { width: 1280, height: 900 },
  api(u) {
    if (u.pathname === "/recruiter/applications/pending-count")
      return { count: 46 };
    if (u.pathname === "/recruiter/applications")
      return {
        items: [item],
        pagination: { limit: 20, offset: 0, total: 46 },
      };
    if (u.pathname === `/recruiter/job-postings/${postingId}/applications/${appId}`)
      return item;
    if (u.pathname === "/recruiter/job-postings")
      return { items: [], pagination: { limit: 50, offset: 0, total: 0 } };
  },
  selector: "main",
};

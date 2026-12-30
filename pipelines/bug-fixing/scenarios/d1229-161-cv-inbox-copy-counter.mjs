// CV Inbox: fixes "CV not showing?" grammar and shows global total ("1 of 46") matching the list header.
const postingId = "33333333-3333-4333-8333-333333333333";
const app = (i, name, email) => ({
  id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`,
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer at Lotus Systems",
  status: "pending",
  submitted_at: "2026-12-28T08:00:00Z",
  candidate: {
    id: `55555555-5555-4555-8555-${String(i).padStart(12, "0")}`,
    name,
    email,
    image: null,
  },
  interview_eligible: false,
  interview_deadline: null,
  reject_reason: null,
  updated_at: "2026-12-28T08:00:00Z",
});
const items = [
  app(1, "Alex Rivera", "alex.rivera@example.com"),
  app(2, "Maya Chen", "maya.chen@example.com"),
  app(3, "Sam Patel", "sam.patel@example.com"),
  app(4, "Jordan Lee", "jordan.lee@example.com"),
];

const scenario = {
  name: "d1229-161-cv-inbox-copy-counter",
  path: "/recruiter/applications",
  viewport: { width: 1280, height: 900 },
  api(u) {
    if (u.pathname === "/recruiter/applications/pending-count")
      return { count: 46 };
    if (u.pathname === "/recruiter/applications")
      return {
        items,
        pagination: { limit: 20, offset: 0, total: 46 },
      };
    if (u.pathname === `/job-postings/${postingId}/applications/${items[0].id}`)
      return {
        ...items[0],
        cv: {
          url: "about:blank",
          expires_at: "2099-12-30T08:00:00Z",
        },
      };
    if (u.pathname === `/job-postings/${postingId}/interview-capacity`)
      return {
        interview_slot: 10,
        funded: true,
        price_per_slot: 20,
        cv_approvals: 2,
        consumed: 1,
        available_to_approve: 8,
        refundable: 0,
        posting_status: "open",
        refunded: null,
      };
    if (u.pathname.startsWith("/job-postings") && u.searchParams.has("limit"))
      return { items: [], pagination: { limit: 1, offset: 0, total: 0 } };
  },
  async prepare(page) {
    await page.getByText("Alex Rivera").first().click();
    await page.waitForTimeout(600);
  },
  selector: "main",
};

// The card below has no mock data and is not part of this bug.
const prepare = scenario.prepare;
scenario.prepare = async (page) => {
  await prepare?.(page);
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    for (const button of document.querySelectorAll("button"))
      if (/try again/i.test(button.textContent ?? ""))
        button.closest("[class*='rounded']:not(button)")?.remove();
  });
};

export default scenario;

// Applications tab from a Job Posting opens CV Inbox pre-filtered to that posting (supporting both ?posting= and ?postingId=).
const postingId = "ba03cc2b-47a1-4d5a-a89f-3e17d772f352";
const appId = "22222222-2222-4222-8222-222222222222";
const item = {
  id: appId,
  job_posting_id: postingId,
  job_posting_title: "Platform Engineer",
  company_name: "Lotus Systems",
  candidate_id: "33333333-3333-4333-8333-333333333333",
  candidate_name: "Ta Ngoc Lan",
  candidate_email: "lan@example.com",
  status: "interview_eligible",
  submitted_at: "2026-12-25T08:00:00Z",
  cv_url: "https://example.com/cv.pdf",
  cv_filename: "cv.pdf",
};

const scenario = {
  name: "d1229-168-applications-tab-posting-filter",
  path: `/recruiter/applications?postingId=${postingId}`,
  viewport: { width: 1280, height: 820 },
  api(u) {
    if (u.pathname === "/recruiter/applications/pending-count")
      return { count: 1 };
    if (u.pathname === "/recruiter/applications")
      return {
        items: [item],
        pagination: { limit: 20, offset: 0, total: 1 },
      };
    if (
      u.pathname ===
      `/recruiter/job-postings/${postingId}/applications/${appId}`
    )
      return item;
    if (u.pathname === `/recruiter/job-postings/${postingId}`)
      return {
        id: postingId,
        title: "Platform Engineer",
        company_name: "Lotus Systems",
        status: "open",
      };
    if (u.pathname === "/recruiter/job-postings")
      return {
        items: [
          {
            id: postingId,
            title: "Platform Engineer",
            status: "open",
            location: "Ho Chi Minh City",
          },
        ],
        pagination: { limit: 50, offset: 0, total: 1 },
      };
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

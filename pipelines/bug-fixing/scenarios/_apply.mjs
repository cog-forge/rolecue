// The job page of a candidate, with the apply dialog open (and, with `sent`, the CV already sent).
const postingId = "33333333-3333-4333-8333-333333333333";
const applicationId = "77777777-7777-4777-8777-777777777777";
const posting = {
  id: postingId,
  title: "Senior Java Backend Engineer",
  company_name: "Lotus Systems",
  location: "Hanoi",
  employment_type: "Full-time",
  salary_min: null,
  salary_max: null,
  salary_currency: "USD",
  seniority_level: "senior",
  created_at: "2026-12-12T08:00:00Z",
  company_website: null,
  interview_duration: 30,
  raw_text: "We build reliable APIs in Java.",
  requirements: [],
  already_applied: false,
};

export const scenario = (name, { sent = false } = {}) => ({
  name,
  path: `/jobs/${postingId}`,
  viewport: { width: 1000, height: 800 },
  wait: 6000,
  user: {
    role: "candidate",
    full_name: "Cam Candidate",
    email: "cam@example.com",
  },
  api(url, method) {
    if (url.pathname === `/job-board/${postingId}`) return posting;
    if (url.pathname.endsWith("/applications/cv-uploads"))
      return {
        upload_id: applicationId,
        request: {
          URL: `${process.env.API_BASE}/cv-storage/x`,
          Method: "PUT",
          Headers: { "Content-Type": "application/pdf" },
          ExpiresAt: "2099-01-01T00:00:00Z",
        },
      };
    if (url.pathname.startsWith("/cv-storage/")) return {};
    if (
      url.pathname === `/job-board/${postingId}/applications` &&
      method === "POST"
    )
      return {
        id: applicationId,
        job_posting_id: postingId,
        status: "pending",
        created_at: "2026-12-20T08:00:00Z",
      };
  },
  async prepare(page) {
    await page.getByRole("button", { name: /apply/i }).first().click();
    if (!sent) return;
    await page
      .locator("#cv-file")
      .setInputFiles({
        name: "cv.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 sample"),
      });
    await page.getByRole("button", { name: /send application/i }).click();
    await page.getByText("Application sent").waitFor();
  },
  selector: "[role=dialog]",
});

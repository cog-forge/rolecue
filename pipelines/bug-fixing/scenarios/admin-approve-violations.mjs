// The AI review says two required rules are broken: Approve has to say so and ask.
import { posting, postingId } from "./_admin-posting.mjs";

const check = (rule_id) => ({ rule_id, severity: "must_fix", status: "violation", evidence: "", suggestion: "Fix this before posting." });
const reviewed = {
  ...posting,
  salary_currency: "USD",
  ai_review: {
    recommendation: "reject_recommended", summary: "Two required rules are broken.", language: "en", policy_version: "1",
    policy_checks: [check("JP-08"), check("JP-09")], field_comparison: [], jd_truncated: false, created_at: "2026-12-12T09:00:00Z",
  },
};
export default {
  name: "admin-approve-violations",
  path: `/admin/job-postings/${postingId}`,
  viewport: { width: 1280, height: 900 },
  user: { role: "admin", full_name: "Ada Admin", email: "admin@example.com" },
  api: (u) => (u.pathname === `/admin/job-postings/${postingId}` ? reviewed : undefined),
  wait: 4000,
  async prepare(page) {
    await page.getByRole("button", { name: /^Approve/ }).first().click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(600);
  },
  selector: "[role=dialog]",
};

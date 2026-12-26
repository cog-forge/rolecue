import { describe, expect, it } from "vitest";
import {
  getActiveNavigation,
  getActiveSectionTab,
  getBreadcrumbSteps,
} from "@/config/navigation";
import type { ProductRole } from "@/config/permissions";

const posting = "44a287db-1454-4163-8822-0e0ab08be275";
const application = "07706e6d-e3bf-499c-b6ed-b46ed919aab0";

function steps(role: ProductRole, url: string) {
  return getBreadcrumbSteps(
    role,
    url,
    getActiveNavigation(role, url),
    getActiveSectionTab(url),
  );
}

describe("header breadcrumb steps", () => {
  it("adds nothing on a sidebar page itself", () => {
    expect(steps("recruiter", "/recruiter/job-postings")).toEqual([]);
    expect(steps("admin", "/admin/users?status=locked")).toEqual([]);
  });

  it("adds one step per level, linking every step but the last", () => {
    expect(
      steps("recruiter", `/recruiter/job-postings/${posting}/questions`),
    ).toEqual([
      { record: posting, href: `/recruiter/job-postings/${posting}` },
      { key: "interviewQuestions" },
    ]);
    expect(steps("recruiter", "/recruiter/job-postings/new")).toEqual([
      { key: "newJobPosting" },
    ]);
    expect(steps("admin", `/admin/users/${application}`)).toEqual([
      { record: application },
    ]);
  });

  it("puts an application opened from a posting under that posting", () => {
    expect(
      steps(
        "recruiter",
        `/recruiter/job-postings/${posting}/applications/${application}`,
      ),
    ).toEqual([
      { record: posting, href: `/recruiter/job-postings/${posting}` },
      { record: application },
    ]);
  });

  it("does not link a level that has no page of its own", () => {
    expect(
      steps(
        "recruiter",
        `/recruiter/interview-results/${posting}/${application}`,
      ),
    ).toEqual([{ record: posting }, { record: application }]);
  });

  it("names a roadmap by its profile under the roadmap library", () => {
    expect(steps("candidate", `/role-profiles/${posting}/roadmap`)).toEqual([
      { record: posting },
    ]);
  });

  it("names each new or settings page after the page itself", () => {
    expect(steps("recruiter", "/recruiter/question-bank/new")).toEqual([
      { key: "newQuestion" },
    ]);
    expect(steps("recruiter", "/recruiter/question-bank/settings")).toEqual([
      { key: "questionBankSettings" },
    ]);
    expect(
      steps("recruiter", `/recruiter/job-postings/${posting}/evaluation`),
    ).toEqual([
      { record: posting, href: `/recruiter/job-postings/${posting}` },
      { key: "evaluationCriteria" },
    ]);
    expect(steps("candidate", "/interviews/new/setup")).toEqual([
      { key: "newInterview" },
      { key: "setup" },
    ]);
  });
});

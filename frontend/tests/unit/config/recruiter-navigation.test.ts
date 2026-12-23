import { describe, expect, it } from "vitest";
import {
  getActiveNavigation,
  getActiveSectionTab,
  workspaceNavigation,
} from "@/config/navigation";
import { routes } from "@/config/routes";

describe("recruiter navigation", () => {
  const items = [
    workspaceNavigation.recruiter.overview,
    ...workspaceNavigation.recruiter.groups.flatMap((g) => g.items),
  ];

  it("keeps the primary destinations to at most seven and none is an action", () => {
    const own = workspaceNavigation.recruiter.groups
      .filter((g) => g.id === "recruitment")
      .flatMap((g) => g.items);
    expect(own.map((i) => i.label)).toEqual([
      "Postings",
      "Candidates",
      "Library",
    ]);
    expect(items.length).toBeLessThanOrEqual(7);
    expect(items.map((i) => i.label)).not.toContain("New Question");
  });

  it.each([
    [routes.recruiter.applications, "Candidates"],
    [routes.recruiter.interviewResults, "Candidates"],
    ["/recruiter/interview-results/p1/a1", "Candidates"],
    ["/recruiter/job-postings/p1/applications/a1", "Candidates"],
    ["/recruiter/job-postings/p1", "Postings"],
    ["/recruiter/job-postings/p1/questions", "Postings"],
    [routes.recruiter.questionBank, "Library"],
    ["/recruiter/question-bank/QB-1", "Library"],
    [routes.recruiter.rubrics, "Library"],
  ])("marks %s as %s", (path, label) => {
    expect(getActiveNavigation("recruiter", path)?.label).toBe(label);
  });
});

describe("section tabs in the header breadcrumb", () => {
  it.each([
    [routes.recruiter.applications, "candidates", "candidates.inbox"],
    [
      `${routes.recruiter.applications}?status=new`,
      "candidates",
      "candidates.inbox",
    ],
    [routes.recruiter.interviewResults, "candidates", "candidates.results"],
    [routes.recruiter.questionBank, "library", "library.questions"],
    [routes.recruiter.rubrics, "library", "library.scoringGuides"],
  ])("resolves %s to %s › %s", (path, section, key) => {
    const active = getActiveSectionTab(path);
    expect(active?.section).toBe(section);
    expect(active?.tab.key).toBe(key);
  });

  it("has no section tab on a page without sub-sections", () => {
    expect(getActiveSectionTab(routes.recruiter.dashboard)).toBeUndefined();
    expect(getActiveSectionTab(routes.recruiter.jobPostings)).toBeUndefined();
  });

  it("never adds section tabs to the sidebar", () => {
    const labels = [
      workspaceNavigation.recruiter.overview,
      ...workspaceNavigation.recruiter.groups.flatMap((g) => g.items),
    ].map((i) => i.href);
    expect(labels).not.toContain(routes.recruiter.interviewResults);
    expect(labels).not.toContain(routes.recruiter.rubrics);
  });
});

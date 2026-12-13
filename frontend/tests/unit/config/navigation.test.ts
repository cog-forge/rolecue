import { describe, expect, it } from "vitest";
import {
  getActiveNavigation,
  getWorkspaceNavigationItems,
  workspaceHome,
  workspaceNavigation,
} from "@/config/navigation";

describe("workspace navigation", () => {
  it("resolves a distinct landing page for every validated role", () => {
    expect(workspaceHome("candidate")).toBe("/dashboard");
    expect(workspaceHome("recruiter")).toBe("/recruiter/dashboard");
    expect(workspaceHome("admin")).toBe("/admin/dashboard");
  });

  it("keeps recruitment, practice and governance destinations isolated", () => {
    const links = (role: "candidate" | "recruiter" | "admin") =>
      getWorkspaceNavigationItems(role).map((item) => item.href);
    expect(
      links("recruiter").every(
        (href) =>
          href.startsWith("/recruiter/") ||
          href === "/avatar-studio" ||
          href === "/marketplace",
      ),
    ).toBe(true);
    expect(links("candidate")).toContain("/avatar-studio");
    expect(links("recruiter")).toContain("/avatar-studio");
    expect(links("admin")).not.toContain("/avatar-studio");
    expect(links("candidate")).toContain("/marketplace");
    expect(links("recruiter")).toContain("/marketplace");
    expect(links("admin")).not.toContain("/marketplace");
    expect(links("candidate")).not.toContain("/admin/users");
    expect(links("admin")).not.toContain("/billing");
    expect(links("admin")).not.toContain("/admin/avatars");
    expect(links("admin")).not.toContain("/admin/questions");
  });

  it.each(["candidate", "recruiter", "admin"] as const)(
    "uses distinct sidebar icons for %s",
    (role) => {
      const icons = [
        ...getWorkspaceNavigationItems(role),
        ...workspaceNavigation[role].groups,
      ].map(({ icon }) => icon);
      expect(new Set(icons).size).toBe(icons.length);
    },
  );

  it("lists exactly the confirmed Admin destinations", () => {
    const adminItems = getWorkspaceNavigationItems("admin").map(
      (item) => `${item.label} -> ${item.href}`,
    );
    expect(adminItems).toEqual([
      "Dashboard -> /admin/dashboard",
      "Accounts -> /admin/users",
      "Job Posting Moderation -> /admin/job-postings",
      "Marketplace Review -> /admin/marketplace",
      "Access Audit -> /admin/access-audit",
      "Interview Sessions -> /admin/interviews",
      "Voice Profiles -> /admin/voices",
      "Interview Guidelines -> /admin/interview-guidelines",
      "Business Settings -> /admin/business-settings",
      "Scoring rubrics -> /admin/rubrics",
      "Question Taxonomy -> /admin/question-taxonomy",
      "Question Bank Setup -> /admin/question-bank",
      "Plans & Limits -> /admin/entitlements",
      "Limit Requests -> /admin/limit-requests",
      "Payment Transactions -> /admin/billing",
      "Revenue Reports -> /admin/revenue",
      "AI Costs -> /admin/ai-costs",
    ]);
  });

  it("matches segment boundaries, ignores query/hash, and maps supporting flows", () => {
    expect(
      getActiveNavigation("candidate", "/marketplace/my-listings/new")?.href,
    ).toBe("/marketplace");
    expect(getActiveNavigation("admin", "/admin/marketplace/item")?.href).toBe(
      "/admin/marketplace",
    );
    expect(getActiveNavigation("candidate", "/roadmaps")?.href).toBe(
      "/roadmaps",
    );
    expect(
      getActiveNavigation(
        "candidate",
        "/role-profiles/profile-1/roadmap?view=chart",
      )?.href,
    ).toBe("/roadmaps");
    expect(
      getActiveNavigation("candidate", "/role-profiles/profile-1")?.href,
    ).toBe("/role-profiles");
    expect(
      getActiveNavigation("candidate", "/jobs/123?tab=details#apply")?.href,
    ).toBe("/jobs");
    expect(getActiveNavigation("candidate", "/jobs-other")).toBeUndefined();
    expect(
      getActiveNavigation("candidate", "/interviews/new/setup")?.href,
    ).toBe("/interviews");
    expect(getActiveNavigation("candidate", "/interviews")?.href).toBe(
      "/interviews",
    );
    expect(getActiveNavigation("candidate", "/reports/report-1")?.href).toBe(
      "/history",
    );
    expect(getActiveNavigation("admin", "/admin/users/123")?.href).toBe(
      "/admin/users",
    );
    expect(getActiveNavigation("admin", "/admin")).toBeUndefined();
    expect(
      getActiveNavigation("recruiter", "/recruiter/job-postings/new")?.href,
    ).toBe("/recruiter/job-postings");
    expect(
      getActiveNavigation(
        "recruiter",
        "/recruiter/job-postings/123?status=open",
      )?.href,
    ).toBe("/recruiter/job-postings");
    expect(getActiveNavigation("candidate", "/profile")).toBeUndefined();
  });
});

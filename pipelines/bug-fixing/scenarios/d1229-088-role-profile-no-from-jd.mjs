// Confirmed Role Profile: requirements list omits the redundant "From the JD" accordion under each requirement.
import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "a");

export default {
  name: "d1229-088-role-profile-no-from-jd",
  path: `/role-profiles/${profileId}`,
  viewport: { width: 1280, height: 820 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${profileId}`) {
      return {
        id: profileId,
        title: "Backend Engineer",
        rawText:
          "We are looking for a Backend Engineer experienced with Go, API design, OpenTelemetry, and Database transactions using PostgreSQL.",
        hasOriginalDocument: false,
        seniorityLevel: "intern",
        requirements: [
          {
            name: "API design",
            target: "Unspecified",
            kind: "skill",
            category: "other",
            type: "required",
            evidenceText: "Experience with API design.",
          },
          {
            name: "Go",
            target: "Unspecified",
            kind: "skill",
            category: "programming_language",
            type: "required",
            evidenceText: "Experienced with Go.",
          },
          {
            name: "OpenTelemetry",
            target: "Unspecified",
            kind: "skill",
            category: "tool",
            type: "required",
            evidenceText: "Tracing with OpenTelemetry.",
          },
          {
            name: "PostgreSQL",
            target: "Unspecified",
            kind: "skill",
            category: "database",
            type: "required",
            evidenceText: "Database transactions using PostgreSQL",
          },
        ],
        refinementNote: "",
        status: "confirmed",
        createdAt: "2026-12-20T08:00:00Z",
      };
    }
    if (u.pathname === `/role-profiles/${profileId}/roadmap`) {
      return {
        __status: 404,
        body: {
          success: false,
          error: { code: "NOT_FOUND", message: "no roadmap" },
        },
      };
    }
    if (u.pathname === "/interviews") {
      return { items: [], total: 0, page: 1, page_size: 100 };
    }
  },
  selector: "main",
};

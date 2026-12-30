// Role Profile review step: single-column layout with Technical requirements full width and Uploaded document collapsed below.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const pid = id(53, "e");

export default {
  name: "d1229-053-role-review-single-column",
  path: `/role-profiles/${pid}`,
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(url) {
    if (url.pathname === `/role-profiles/${pid}`)
      return {
        id: pid,
        title: "Platform Engineer",
        seniorityLevel: "senior",
        requirements: [
          {
            name: "Kubernetes",
            target: "Proficient",
            kind: "skill",
            category: "tool",
            type: "required",
            evidenceText: "Operate multi-cluster Kubernetes workloads",
          },
          {
            name: "OpenTelemetry",
            target: "Familiar",
            kind: "skill",
            category: "tool",
            type: "preferred",
            evidenceText: "Instrument services with OpenTelemetry",
          },
        ],
        refinementNote: "",
        rawText:
          "Operate multi-cluster Kubernetes workloads and instrument services with OpenTelemetry.",
        hasOriginalDocument: true,
        status: "review",
        createdAt: "2026-12-28T09:00:00Z",
      };
  },
  selector: "main",
};

import { candidate, id } from "./_batch-1216.mjs";

const appId = id(5, "c");

export default {
  name: "application-detail-polish",
  path: `/applications/${appId}`,
  viewport: { width: 1200, height: 1100 },
  user: candidate,
  api(u) {
    if (u.pathname === `/applications/${appId}`) {
      return {
        id: appId,
        job_posting_id: id(5, "d"),
        job_posting_title: "Platform Engineer at Mekong Labs",
        company_name: "Mekong Labs",
        job_posting_location: "Đà Nẵng",
        status: "interviewed",
        reject_reason: null,
        interview_deadline: "2026-12-21T01:38:00Z",
        can_start_interview: false,
        blocker: "awaiting_final_decision",
        interview: {
          id: id(5, "b"),
          status: "completed",
          end_reason: "completed",
          started_at: "2026-12-18T08:00:00Z",
          completed_at: "2026-12-18T08:30:00Z",
        },
        posting: {
          title: "Platform Engineer",
          raw_text:
            "Platform Engineer\nBuild and verify features with Terraform.\n- Container rollout using Docker\n- Infrastructure changes using Terraform\n- Production incidents using CloudWatch\n- Service reliability using PostgreSQL",
          interview_duration: 30,
          requirements: [
            { name: "Docker", target: "Proficient", type: "required" },
            { name: "Terraform", target: "Proficient", type: "required" },
            { name: "CloudWatch", target: "Familiar", type: "preferred" },
            { name: "PostgreSQL", target: "Familiar", type: "preferred" },
          ],
        },
        created_at: "2026-12-17T08:00:00Z",
        updated_at: "2026-12-18T08:30:00Z",
      };
    }
  },
  selector: "main",
};

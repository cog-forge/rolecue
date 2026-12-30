// The recruitment preflight of an eligible application. `options.blocked` leaves the room unchosen,
// `options.prepare` runs after load. Uses a fake microphone and camera.
const id = "77777777-7777-4777-8777-777777777777";

export const preflight = (
  name,
  { blocked = false, height = 1500, prepare } = {},
) => ({
  name,
  path: `/interviews/new/preflight?applicationId=${id}`,
  viewport: { width: 1280, height },
  wait: 6000,
  user: {
    role: "candidate",
    full_name: "Cam Candidate",
    email: "cam@example.com",
  },
  permissions: ["microphone", "camera"],
  launchArgs: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
  prepare,
  api(url) {
    if (url.pathname === `/applications/${id}`)
      return {
        id,
        job_posting_id: "33333333-3333-4333-8333-333333333333",
        job_posting_title: "Senior Java Backend Engineer",
        company_name: "Lotus Systems",
        job_posting_location: "Hanoi",
        status: "interview_eligible",
        reject_reason: null,
        interview_deadline: new Date(Date.now() + 86000000).toISOString(),
        can_start_interview: true,
        blocker: null,
        created_at: "2026-12-20T08:00:00Z",
        posting: { interview_duration: 30, raw_text: "", requirements: [] },
      };
    if (url.pathname === `/interview-setups/recruitment/${id}`)
      return {
        mode: "recruitment",
        application_id: id,
        target_title: "Senior Java Backend Engineer",
        avatar: {
          id: "88888888-8888-4888-8888-888888888888",
          name: "Company interviewer",
        },
        voice: { id: "99999999-9999-4999-8999-999999999999", name: "Voice" },
        environment: blocked ? null : "executive-3d",
        saved: true,
        ready: !blocked,
        blockers: blocked
          ? [{ code: "environment_required", field: "environment" }]
          : [],
      };
  },
});

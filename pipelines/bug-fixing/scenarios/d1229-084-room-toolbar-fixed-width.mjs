// Interview room control bar: fixed width with mic/camera pinned left and More pinned right so controls never shift across states.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const interviewId = id(84, "d");

export default {
  name: "d1229-084-room-toolbar-fixed-width",
  path: `/interviews/${interviewId}/room`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(url) {
    if (url.pathname === `/interviews/${interviewId}`)
      return {
        id: interviewId,
        type: "practice",
        avatar_id: null,
        role_profile_id: null,
        application_id: null,
        completed_at: null,
        end_reason: null,
      };
  },
  selector: "[role='toolbar']",
};

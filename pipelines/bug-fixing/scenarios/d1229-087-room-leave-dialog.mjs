// Interview room Leave confirmation dialog: concise heading and copy without the disconnect paragraph.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const interviewId = id(87, "d");

export default {
  name: "d1229-087-room-leave-dialog",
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
    if (url.pathname === "/interviews/practice-price")
      return { practice_coins: 10 };
  },
  async prepare(page) {
    await page.getByRole("button", { name: "Leave", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    await page.waitForTimeout(300);
  },
  selector: "[role='dialog']",
};

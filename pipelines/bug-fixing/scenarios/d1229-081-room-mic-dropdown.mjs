// Interview room More settings popover: Microphone input Select opens cleanly as a popper below the trigger instead of overlapping it.
import { id } from "./_batch-1216.mjs";

const candidate = { full_name: "Alex Rivera", email: "alex@example.com", role: "candidate" };
const interviewId = id(81, "d");

export default {
  name: "d1229-081-room-mic-dropdown",
  path: `/interviews/${interviewId}/room`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  permissions: ["microphone"],
  launchArgs: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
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
  async prepare(page) {
    await page.getByRole("button", { name: "More" }).click();
    await page.locator("#room-microphone-input").click();
    await page.waitForTimeout(300);
  },
  selector: "[aria-label='More']",
};

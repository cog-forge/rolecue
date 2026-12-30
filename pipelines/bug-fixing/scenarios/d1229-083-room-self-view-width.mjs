// Interview room right column on desktop: self-view camera box matches the full width of the Live transcript panel above it.
import { id } from "./_batch-1216.mjs";

const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};
const interviewId = id(83, "d");

export default {
  name: "d1229-083-room-self-view-width",
  path: `/interviews/${interviewId}/room`,
  viewport: { width: 1280, height: 800 },
  user: candidate,
  permissions: ["camera", "microphone"],
  launchArgs: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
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
    await page
      .getByRole("button", { name: /camera/i })
      .first()
      .click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("switch", { name: "Conversation" }).click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  },
  selector: "div:has(> #room-transcript)",
};

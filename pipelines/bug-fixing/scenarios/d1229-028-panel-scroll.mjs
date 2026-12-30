// The inbox with an application open and the right side scrolled a little.
import { api, postingId, applicationId } from "./_detail.mjs";
export default {
  name: "d1229-028-panel-scroll",
  path: `/recruiter/applications?application=${applicationId}&posting=${postingId}`,
  viewport: { width: 1280, height: 900 },
  wait: 6000,
  api,
  async prepare(page) {
    await page.mouse.move(850, 600);
    await page.mouse.wheel(0, 220);
    await page.waitForTimeout(800);
  },
};

// -5 is a whole number outside the range: the message has to say the range, as it is typed.
import base from "./admin-business-settings.mjs";
export default {
  ...base,
  name: "admin-settings-range",
  viewport: { width: 1280, height: 900 },
  async prepare(page) {
    await page.getByRole("textbox").first().fill("-5");
    await page.getByRole("button", { name: /save/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
  },
};

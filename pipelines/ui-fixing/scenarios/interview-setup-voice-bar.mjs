import base from "./interview-setup-continue-guard.mjs";

export default {
  ...base,
  name: "interview-setup-voice-bar",
  async prepare(page) {
    await page.getByRole("tab", { name: /Voice/i }).click();
    await page.getByPlaceholder(/Search voices/i).waitFor({ state: "visible" });
  },
};

// Microphone check after a sentence was heard: a fake microphone and a mocked speech-to-text answer.
import { preflight } from "./_preflight.mjs";

const base = preflight("d1229-039-heard-green", {
  height: 1600,
  async prepare(page) {
    await page
      .getByRole("button", { name: "Test microphone", exact: true })
      .click();
    await page.getByText("Microphone ready", { exact: true }).waitFor();
    await page.locator("button", { hasText: "Test again" }).first().click();
    await page
      .getByRole("button", { name: /We heard you/ })
      .waitFor({ timeout: 30000 });
    await page.mouse.move(0, 0);
  },
});

export default {
  ...base,
  api(url, method, body) {
    if (url.pathname === "/interviews/speech-check")
      return { status: "ok", text: "Hello, can you hear me?" };
    return base.api(url, method, body);
  },
  selector:
    "section[aria-labelledby]:has([aria-label='Microphone input level'])",
};

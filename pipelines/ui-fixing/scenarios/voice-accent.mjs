import { qbankApi } from "./_qbank.mjs";
import { id, listed } from "./_batch-1216.mjs";
const voices = [["Aarav", "en-IN"], ["Abbi", "en-GB"], ["Abeo", "en-NG"], ["Ana", "en-US"], ["Natasha", "en-AU"]]
  .map(([name, locale], i) => ({ id: id(i + 1, "b"), name, locale }));
export default {
  name: "voice-accent",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/voices") return listed(voices);
    if (u.pathname === "/inventory/avatars") return listed([]);
    if (u.pathname.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
  },
  async prepare(page) {
    const voice = page.locator("#posting-voice");
    await voice.scrollIntoViewIfNeeded();
    await voice.click();
    await page.waitForTimeout(500);
  },
};

import { qbankApi } from "./_qbank.mjs";
import { id, listed } from "./_batch-1216.mjs";
const voices = [["Guy", "en-US"], ["Jenny", "en-US"], ["Ryan", "en-GB"], ["Sonia", "en-GB"]].map(([name, locale], i) => ({ id: id(i + 1, "b"), name, locale }));
// Voice names carried the language twice ("Jenny · American English"); required fields said "(required)" in the label.
export default {
  name: "posting-voice-label",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/voices") return listed(voices);
    if (u.pathname === "/inventory/avatars") return listed([]);
    if (u.pathname.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
    return undefined;
  },
  async prepare(page) {
    const voice = page.locator("#posting-voice");
    await voice.scrollIntoViewIfNeeded();
    await voice.click();
    await page.waitForTimeout(600);
  },
};

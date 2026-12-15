import { qbankApi } from "./_qbank.mjs";
// New posting, Interviewer step: a recruiter could not hear a voice before choosing it.
const uuid = (n) => `88888888-8888-4888-8888-${String(n).padStart(12, "0")}`;
const voices = ["Guy", "Jenny", "Ryan", "Sonia"].map((name, i) => ({ id: uuid(i + 1), name }));
const avatars = [{ id: uuid(20), name: "Hạ", personality: "friendly", created_at: "2026-12-01T08:00:00Z", updated_at: "2026-12-01T08:00:00Z" }];
export default {
  name: "posting-voice-preview",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/voices") return { items: voices, pagination: { limit: 100, offset: 0, total: voices.length } };
    if (u.pathname === "/inventory/avatars") return { items: avatars, pagination: { limit: 100, offset: 0, total: 1 } };
    if (u.pathname.startsWith("/recruiter/question-bank")) return qbankApi(u, m, b);
  },
  async prepare(page) {
    const voice = page.locator("#posting-voice");
    await voice.scrollIntoViewIfNeeded();
    await voice.click();
    await page.getByRole("option", { name: "Jenny" }).click();
    await page.waitForTimeout(400);
    await page.getByText("Interviewer voice").first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
  },
};

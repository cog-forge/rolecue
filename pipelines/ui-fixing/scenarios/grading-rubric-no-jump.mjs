import { apiFor, bankOf, question, done, postingId, rubricB } from "./_d1220.mjs";
const questions = [...Array.from({ length: 24 }, (_, i) => question(i + 1)), done(30), done(31)];
const bank = bankOf(questions);
// Changing one question's rubric moved it to another group and the page scrolled after it, away from the next
// question to configure. The page now stays where it is.
export default {
  name: "grading-rubric-no-jump",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 900 },
  api: apiFor(() => bank, (u, m, b) => {
    if (m === "PATCH" && u.pathname.includes("/questions/")) {
      const qid = u.pathname.split("/").pop();
      const q = questions.find((x) => x.id === qid);
      return { ...q, ...b, rubric_id: rubricB, expected_answer: b?.expected_answer ?? "Reference answer.", grading_incomplete: false, grading_issues: [], revision: "saved" };
    }
    return undefined;
  }),
  async prepare(page) {
    await page.waitForTimeout(1200);
    const open = page.getByRole("button", { name: "Review grading for question 12" });
    await open.scrollIntoViewIfNeeded();
    await open.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reference answer").fill("Use an idempotency key and store the first result.");
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: /Compare options and choose/ }).click();
    await dialog.getByRole("checkbox").click();
    await dialog.getByRole("button", { name: /^Save/ }).click();
    await page.waitForTimeout(1200);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1500);
    console.log("scrollY after closing:", await page.evaluate(() => Math.round(window.scrollY)));
  },
};

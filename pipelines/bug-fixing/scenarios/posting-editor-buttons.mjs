import { postingBankApi, postingId } from "./_posting-bank.mjs";
// Edit-question form: Save question / Cancel were oversized.
export default {
  name: "posting-editor-buttons",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1000 },
  api: postingBankApi,
  async prepare(page) {
    await page.getByRole("button", { name: "Edit question 1" }).click();
    await page.getByRole("button", { name: "Cancel" }).first().waitFor();
    await page.waitForTimeout(600);
  },
  selector: 'xpath=//button[contains(.,"Save question")]/ancestor::form[1]',
};

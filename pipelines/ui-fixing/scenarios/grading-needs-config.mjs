import { postingBankApi, postingId } from "./_posting-bank.mjs";
// "Needs configuration" badge: it did not say what was missing, so users did not know what to do next.
export default {
  name: "grading-needs-config",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1280, height: 1000 },
  api: postingBankApi,
  selector: "xpath=//*[@id='question-99999999-9999-4999-8999-000000000001']",
};

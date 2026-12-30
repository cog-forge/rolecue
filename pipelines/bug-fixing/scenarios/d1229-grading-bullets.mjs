// The "need grading configuration" box lists its questions as bullet points.
import { postingBankApi, postingId } from "./_posting-bank.mjs";
export default {
  name: "d1229-grading-bullets",
  path: `/recruiter/job-postings/${postingId}/questions`,
  viewport: { width: 1100, height: 900 },
  wait: 6000,
  api: postingBankApi,
  selector:
    "xpath=//*[@id='grading-readiness']/ancestor::div[contains(@class,'overflow-hidden')][1]",
};

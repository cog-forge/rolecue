import { api, postingId, applicationId } from "./_detail.mjs";
export default {
  name: "d1229-026-detail-headings",
  path: `/recruiter/job-postings/${postingId}/applications/${applicationId}`,
  viewport: { width: 1280, height: 900 },
  wait: 6000,
  api,
};

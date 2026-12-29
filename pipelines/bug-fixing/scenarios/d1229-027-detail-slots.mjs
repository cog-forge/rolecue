import { api, postingId, applicationId } from "./_detail.mjs";
export default {
  name: "d1229-027-detail-slots",
  path: `/recruiter/job-postings/${postingId}/applications/${applicationId}`,
  viewport: { width: 1280, height: 1300 },
  wait: 6000,
  api,
};

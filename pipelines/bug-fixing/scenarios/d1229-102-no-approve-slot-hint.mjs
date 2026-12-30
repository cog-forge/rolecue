// Review applications: remove redundant "interview slots held" paragraph under Approve CV.
import { api, postingId, applicationId } from "./_detail.mjs";

export default {
  name: "d1229-102-no-approve-slot-hint",
  path: `/recruiter/job-postings/${postingId}/applications/${applicationId}`,
  viewport: { width: 1280, height: 1000 },
  wait: 5000,
  api,
  selector: "main",
};

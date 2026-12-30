import { pid, fundApi } from "./_fund.mjs";
export default {
  name: "fund-overview", path: `/recruiter/job-postings/${pid}`, viewport: { width: 1280, height: 1000 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" }, fullPage: true, api: fundApi,
};

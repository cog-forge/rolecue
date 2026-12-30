import { qbankApi } from "./_qbank.mjs";
export default {
  name: "qb-list-no-status", path: "/recruiter/question-bank", viewport: { width: 1280, height: 900 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api: (u, m, b) => qbankApi(u, m, b, { total: 48 }),
};

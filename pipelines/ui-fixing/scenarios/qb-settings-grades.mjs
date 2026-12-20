import { qbankApi } from "./_qbank.mjs";
export default {
  name: "qb-settings-grades", path: "/recruiter/question-bank/settings?tab=grades", viewport: { width: 1280, height: 800 },
  user: { full_name: "Nam Recruiter", email: "nam@example.com", role: "recruiter" },
  api(u, m, b) {
    if (u.pathname === "/recruiter/grade-bands")
      return { bands: [
        { up_to: 40, label: "Not yet", color: "#B91C1C" }, { up_to: 60, label: "Borderline", color: "#EA580C" },
        { up_to: 80, label: "Good", color: "#65A30D" }, { up_to: 100, label: "Excellent", color: "#15803D" },
      ], is_default: false };
    return qbankApi(u, m, b);
  },
};

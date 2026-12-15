import { qbankApi } from "./_qbank.mjs";
// Table footer: a stray divider line, oversized page buttons and loose padding.
export default {
  name: "qb-footer",
  path: "/recruiter/question-bank?page=5",
  viewport: { width: 1280, height: 900 },
  api: (u, m, b) => qbankApi(u, m, b, { total: 48 }),
  selector: ".border-t.bg-muted\\/30",
};

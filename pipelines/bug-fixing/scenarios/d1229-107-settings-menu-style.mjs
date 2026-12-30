// Question Bank Settings left menu: tighter corner radius (rounded-lg) and softer dark-mode group background.
import { qbankApi } from "./_qbank.mjs";

export default {
  name: "d1229-107-settings-menu-style",
  path: "/recruiter/question-bank/settings?tab=difficulty",
  viewport: { width: 1280, height: 900 },
  dark: true,
  api: (u, m, b) => qbankApi(u, m, b),
  selector: "main nav",
};

// Top postings without the "up from zero" comparison line.
import base from "./recruiter-dashboard.mjs";
const api = (u) => {
  const data = base.api(u);
  if (u.pathname !== "/recruiter/overview") return data;
  return {
    ...data,
    top_postings: data.top_postings.map((p) => ({
      ...p,
      previous_applications: 0,
    })),
  };
};
export default {
  ...base,
  api,
  name: "d1229-003-top-postings",
  viewport: { width: 1100, height: 1100 },
  wait: 6000,
  selector: "section[aria-labelledby='recruiter-top-postings']",
};

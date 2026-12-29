// The apply dialog of a posting that gives 72 hours; the unfixed app always says 24.
import { scenario } from "./_apply.mjs";
const base = scenario("d1229-031-interview-window");
export default {
  ...base,
  api(url, method, body) {
    const data = base.api(url, method, body);
    return data && url.pathname.startsWith("/job-board/") && data.title
      ? { ...data, interview_window_hours: 72 }
      : data;
  },
};

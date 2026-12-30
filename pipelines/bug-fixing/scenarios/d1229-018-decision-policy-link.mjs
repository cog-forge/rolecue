import base from "./admin-posting-review.mjs";
export default {
  ...base,
  name: "d1229-018-decision-policy-link",
  viewport: { width: 1280, height: 900 },
  wait: 6000,
  selector: "[aria-labelledby]:has(button:has-text('Reject'))",
};

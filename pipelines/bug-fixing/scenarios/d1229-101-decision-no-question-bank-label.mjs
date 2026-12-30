// Admin Moderation Decision card: remove redundant "Question bank" label above core questions count.
import base from "./admin-posting-review.mjs";

export default {
  ...base,
  name: "d1229-101-decision-no-question-bank-label",
  viewport: { width: 1280, height: 900 },
  selector: "section[aria-labelledby='decision-heading']",
};

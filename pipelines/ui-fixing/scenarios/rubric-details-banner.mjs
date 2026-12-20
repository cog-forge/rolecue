import base from "./rubric-details-colours.mjs";
// The read-only notice put its text and its button on different lines of the bar.
export default {
  ...base,
  name: "rubric-details-banner",
  viewport: { width: 1280, height: 700 },
  selector: "xpath=//button[contains(., 'Duplicate and edit')]/..",
};

import base from "./admin-posting-review.mjs";
export default {
  ...base,
  name: "d1229-021-posting-details",
  viewport: { width: 1280, height: 900 },
  wait: 6000,
  selector: "xpath=(//dl)[last()]",
};

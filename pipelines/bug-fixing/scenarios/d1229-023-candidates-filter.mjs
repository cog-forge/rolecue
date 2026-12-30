import base from "./applications-list.mjs";
export default {
  ...base,
  name: "d1229-023-candidates-filter",
  viewport: { width: 1280, height: 640 },
  wait: 6000,
  selector: "[role=search]",
};

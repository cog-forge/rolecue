import base from "./rubric-library-recruiter.mjs";
// A Recruiter could open System templates or My rubrics but not both at once.
export default {
  ...base,
  name: "rubric-all-tab",
  viewport: { width: 1280, height: 760 },
  async prepare(page) { await page.waitForTimeout(2500); },
  selector: "xpath=//*[@role='tablist']/ancestor::*[contains(@class,'border-b')][1]",
};

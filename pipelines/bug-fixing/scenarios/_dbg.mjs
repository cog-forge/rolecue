import base from "./rubric-library-recruiter.mjs";
export default { ...base, name: "_dbg", async prepare(page) { await page.waitForTimeout(3000); } };

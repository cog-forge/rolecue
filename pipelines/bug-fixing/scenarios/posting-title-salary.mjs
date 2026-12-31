// A one-letter title, a salary of 999,999,999 and no questions: the form has to refuse all three.
export default {
  name: "posting-title-salary",
  path: "/recruiter/job-postings/new",
  viewport: { width: 1280, height: 2350 },
  wait: 5000,
  api(url) {
    if (url.pathname === "/wallet") return { balance: 100 };
    return undefined;
  },
  prepare: async (page) => {
    await page.getByLabel(/^Title/).first().fill("a");
    await page.getByLabel(/minimum/i).first().fill("1");
    await page.getByLabel(/maximum/i).first().fill("999999999");
    await page.getByLabel(/total interview questions/i).first().fill("0");
    await page.getByRole("button", { name: /^save/i }).first().click();
    await page.waitForTimeout(1200);
  },
};

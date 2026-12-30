export default {
  name: "landing-footer",
  path: "/",
  viewport: { width: 1280, height: 640 },
  user: null,
  wait: 4000,
  async prepare(page) {
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(1500);
  },
};

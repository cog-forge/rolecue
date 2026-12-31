// The session is still loading: the header must not claim the visitor is signed out.
export default {
  name: "landing-session-flash",
  path: "/",
  viewport: { width: 1280, height: 260 },
  user: null,
  wait: 1500,
  prepare: async (page) => {
    await page.route("**/api/auth/get-session**", () => {});
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(3000);
  },
};

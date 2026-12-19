export default {
  name: "login-inline-error",
  path: "/login",
  viewport: { width: 1280, height: 800 },
  noUser: true,
  async prepare(page) {
    await page.route("**/api/auth/sign-in/email", (r) =>
      r.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" }) }));
    await page.waitForTimeout(2500);
    await page.fill("#login-email", "bao.candidate1@gmail.com");
    await page.fill("#login-password", "wrong-pass");
    await page.click("button[type=submit]");
    await page.waitForTimeout(1200);
  },
};

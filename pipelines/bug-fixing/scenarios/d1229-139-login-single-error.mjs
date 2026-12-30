// Login form shows only one verification error box when sign-in fails with EMAIL_NOT_VERIFIED
// (and hides the duplicate generic error alert box).
export default {
  name: "d1229-139-login-single-error",
  path: "/login",
  viewport: { width: 900, height: 820 },
  user: null,
  async prepare(page) {
    await page.route("**/api/auth/sign-in/email", (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({
          code: "EMAIL_NOT_VERIFIED",
          message: "Email is not verified",
        }),
      }),
    );
    await page.fill("#login-email", "candidate@example.com");
    await page.fill("#login-password", "Password123!");
    await page.click('button[type="submit"]');
    await page.waitForTimeout(800);
  },
  selector: "main",
};

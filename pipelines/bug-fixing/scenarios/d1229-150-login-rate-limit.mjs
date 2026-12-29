// Login form shows rate-limit message instead of network fallback on HTTP 429 from Better Auth.
export default {
  name: "d1229-150-login-rate-limit",
  path: "/login",
  viewport: { width: 900, height: 820 },
  user: null,
  async prepare(page) {
    await page.route("**/api/auth/sign-in/email", (route) =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          message: "Too many requests. Please try again later.",
        }),
      }),
    );
    await page.fill("#login-email", "candidate@example.com");
    await page.fill("#login-password", "Password123!");
    await page.click('button[type="submit"]');
    await page.waitForSelector("#login-form-error");
  },
  selector: "main",
};

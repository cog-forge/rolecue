// A locked account lands on the 403 page; it must say so and offer Sign out.
import { candidate } from "./_batch-1216.mjs";

export default {
  name: "d1229-132-locked-account-sign-out",
  path: "/dashboard",
  viewport: { width: 1100, height: 700 },
  user: null,
  api(u) {
    if (u.pathname === "/auth/me")
      return {
        __status: 403,
        body: {
          success: false,
          error: { code: "FORBIDDEN", message: "account is locked" },
        },
      };
  },
  async prepare(page) {
    // The account check goes to the app's own auth route, not the mocked API.
    await page.route("**/api/auth/get-session**", (r) =>
      r.fulfill({
        json: {
          session: {
            id: "s1",
            userId: "u1",
            token: "t",
            expiresAt: "2027-01-01T00:00:00Z",
          },
          user: {
            id: "u1",
            name: "Minh Khang",
            email: "khang@example.com",
            emailVerified: true,
            banned: true,
            role: "user",
          },
        },
      }),
    );
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(3500);
  },
};

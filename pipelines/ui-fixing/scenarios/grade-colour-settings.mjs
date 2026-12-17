import { id } from "./_batch-1216.mjs";

// The Recruiter's Settings card for grade ranges. A new screen, so only the "after" capture means anything.
export default {
  name: "grade-colour-settings",
  path: "/settings",
  viewport: { width: 1100, height: 900 },
  user: { full_name: "Lê Thu Hà", email: "ha@example.com", role: "recruiter" },
  api(u) {
    if (u.pathname === "/recruiter/grade-bands") {
      return {
        bands: [
          { up_to: 50, label: "Weak", color: "#dc2626" },
          { up_to: 70, label: "Fair", color: "#d97706" },
          { up_to: 100, label: "Good", color: "#16a34a" },
        ],
        is_default: false,
      };
    }
    if (u.pathname === "/wallet") return { id: id(1, "e"), user_id: id(1), balance: 1040 };
  },
  async prepare(page) {
    await page.locator("#grade-colours").scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
  },
  selector: "#grade-colours",
};

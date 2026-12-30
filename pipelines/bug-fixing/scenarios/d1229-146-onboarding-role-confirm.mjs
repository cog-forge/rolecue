// New user selects a role in OnboardingDialog and clicks Continue.
// Before: immediately locks the role and jumps to "Your details".
// After: shows a confirmation step explaining that the role choice is permanent.
const baseUser = {
  id: "33333333-3333-4333-8333-333333333333",
  full_name: "New User",
  email: "new@example.com",
  image: null,
  role: "candidate",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: false,
  onboarding_completed: false,
};

export default {
  name: "d1229-146-onboarding-role-confirm",
  path: "/dashboard",
  viewport: { width: 1024, height: 860 },
  user: baseUser,
  api(u, m) {
    if (u.pathname === "/onboarding/role" && m === "POST") {
      return { ...baseUser, onboarding_role_selected: true };
    }
    if (u.pathname === "/profile" && m === "GET") {
      return {
        id: baseUser.id,
        full_name: baseUser.full_name,
        email: baseUser.email,
        image: null,
        role: "candidate",
        email_verified: true,
        company_name: null,
        company_website: null,
        created_at: "2026-12-20T08:00:00Z",
        updated_at: "2026-12-20T08:00:00Z",
      };
    }
  },
  async prepare(page) {
    await page.getByText("candidate", { exact: false }).first().click();
    await page.locator("form button[type='submit']").first().click();
    await page.waitForTimeout(600);
  },
  selector: "[role='dialog']",
};

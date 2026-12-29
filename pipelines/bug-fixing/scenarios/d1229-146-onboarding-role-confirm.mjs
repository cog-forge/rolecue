// New user selects a role in OnboardingDialog and clicks Continue.
// A confirmation step explains that the role choice is permanent before locking it in.
export default {
  name: "d1229-146-onboarding-role-confirm",
  path: "/dashboard",
  viewport: { width: 1024, height: 860 },
  user: {
    id: "33333333-3333-4333-8333-333333333333",
    full_name: "New User",
    email: "new@example.com",
    role: "candidate",
    onboarding_role_selected: false,
    onboarding_completed: false,
  },
  async prepare(page) {
    await page.getByText("candidate", { exact: false }).first().click();
    await page.locator("form button[type='submit']").first().click();
    await page.waitForTimeout(400);
  },
  selector: "[role='dialog']",
};

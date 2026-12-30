// New Role Profile page: primary submit button renamed from "Find requirements" to "Continue".
const candidate = {
  full_name: "Alex Rivera",
  email: "alex@example.com",
  role: "candidate",
};

export default {
  name: "d1229-063-role-entry-continue-btn",
  path: "/role-profiles/new",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api() {},
  async prepare(page) {
    await page
      .locator("button[type='submit']")
      .first()
      .scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
  },
  selector: "form",
};

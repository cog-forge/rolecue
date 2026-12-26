import { expect, test } from "@playwright/test";

test("public navigation and protected routes enforce login", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Walk in ready.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Start now" }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Do one round before the real one."),
  ).toBeVisible();
  await expect(page.getByText("Built on your role")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute("href", "#main-content");
  await page.getByRole("button", { name: "Can I start for free?" }).click();
  await expect(
    page.getByText(/each practice session costs 5 coins/i),
  ).toBeVisible();
  await page.route("**/auth/me", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        error: {
          code: "INVALID_TOKEN",
          message: "a valid session is required",
        },
      }),
    }),
  );
  await page.goto("/interviews");
  await expect(page).toHaveURL(
    /\/login\?session=ended&returnTo=%2Finterviews$/,
  );
  await page.goto("/admin/users");
  await expect(page).toHaveURL(
    /\/login\?session=ended&returnTo=%2Fadmin%2Fusers$/,
  );
});

test("mobile navigation exposes the landing anchors", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("link", { name: "FAQ" })).toBeVisible();
  await page.getByRole("link", { name: "FAQ" }).click();
  await expect(page.locator("#questions")).toBeVisible();
});

test("FAQ honors reduced-motion preferences", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  await page.getByRole("button", { name: "Can I start for free?" }).click();

  const content = page.locator('[data-slot="accordion-content"]').filter({
    hasText: /each practice session costs 5 coins/i,
  });

  await expect(content).toBeVisible();
  await expect(content).toHaveCSS("animation-name", "none");
});

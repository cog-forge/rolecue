import { expect, test } from "@playwright/test";
import { mockMarketplace } from "./fixtures/marketplace-api";
import { listingId } from "../fixtures/marketplace";

test("requests the 3D preview of the selected listing only after the buyer opens it", async ({
  page,
}) => {
  const calls = await mockMarketplace(page);
  const path = `/marketplace/listings/${listingId}/preview-model`;
  const requests: string[] = [];
  await page.route(`**${path}`, (route) => {
    if (route.request().method() === "GET") requests.push(path);
    return route.fallback();
  });

  await page.goto("/marketplace");
  await page.getByRole("heading", { name: "Refund Bot" }).click();
  const open = page.getByRole("button", { name: "View 3D", exact: true });
  await expect(open).toBeVisible();
  expect(requests).toEqual([]);

  await open.click();
  await expect(
    page.getByRole("alert").filter({ hasText: /3D preview couldn’t load/ }),
  ).toBeVisible();
  expect(requests).toEqual([path]);
  expect(
    calls.reads.some((path) => path.startsWith("/inventory/avatars/")),
  ).toBe(false);
  expect(calls.writes).toHaveLength(0);

  await page.getByRole("button", { name: "Image", exact: true }).click();
  await expect(page.getByText("Image preview unavailable")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Buy for 20 coins" }),
  ).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { mockRoomPreview, roomId } from "./fixtures/room-preview-api";

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
for (const recruitment of [false, true]) {
  test(`a resumed ${recruitment ? "recruitment" : "practice"} session opens directly in Executive Prestige`, async ({
    page,
  }) => {
    const calls = await mockRoomPreview(page, {
      recruitment,
      savedRoom: "office-3d",
    });
    await page.goto(`/interviews/${roomId}/room`);
    await expect(
      page.getByRole("region", { name: "Interview room", exact: true }),
    ).toHaveAttribute("data-background", "executive-3d");
    await expect(page.getByText("Your turn to answer")).toBeVisible();
    await expect(page.getByText("Skip intro")).toHaveCount(0);
    expect(calls.setupReads).toEqual([]);
  });
}

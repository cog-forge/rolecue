import { expect, test } from "@playwright/test";
import {
  mockRoomPreview,
  roomId,
  setupProfileId,
  setupApplicationId,
} from "./fixtures/room-preview-api";

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
for (const recruitment of [false, true]) {
  for (const savedRoom of ["office-3d", "silicon-valley-3d"])
    test(`a resumed ${recruitment ? "recruitment" : "practice"} session restores ${savedRoom} or falls back to Executive`, async ({
      page,
    }) => {
      const calls = await mockRoomPreview(page, {
        recruitment,
        savedRoom,
      });
      await page.goto(`/interviews/${roomId}/room`);
      await expect(
        page.getByRole("region", { name: "Interview room", exact: true }),
      ).toHaveAttribute(
        "data-background",
        savedRoom === "office-3d" ? "executive-3d" : savedRoom,
      );
      await expect(page.getByText("Your turn to answer")).toBeVisible();
      await expect(page.getByText("Skip intro")).toHaveCount(0);
      expect(calls.setupReads).toContain(
        `/interview-setups/${recruitment ? "recruitment" : "practice"}/${recruitment ? setupApplicationId : setupProfileId}`,
      );
    });
}

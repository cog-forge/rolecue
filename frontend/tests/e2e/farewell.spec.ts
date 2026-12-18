import { cors } from "./fixtures/avatar-api";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { mockRoomPreview, roomId } from "./fixtures/room-preview-api";
const room = `/interviews/${roomId}/room`;

// The optional real-interviewer test below loads a private local likeness, which must never be
// embedded in Playwright traces or videos.
test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-gl=angle",
      "--use-angle=gl",
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      "--enable-unsafe-swiftshader",
    ],
  },
});

const stage = (page: Page) =>
  page.getByRole("region", { name: "Interview room", exact: true });
async function answer(page: Page) {
  await page.getByRole("button", { name: "Type instead" }).click();
  await page.getByLabel("Your answer").fill("I designed a rate limiter.");
  await page.getByRole("button", { name: "Send answer" }).click();
}

test("a missing avatar never holds up the report after the mocked completion", async ({
  page,
}) => {
  await mockRoomPreview(page);
  await page.goto(room);
  await answer(page);
  await expect(
    page.getByText("Interview complete", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Skip", exact: true }),
  ).toHaveCount(0);
  await expect(page).toHaveURL("/reports/" + roomId);
});

const modelPath = process.env.KAN58_VRM_PATH;
if (modelPath) {
  for (const mode of ["play", "skip", "reduce"] as const) {
    test("3D farewell after the last answer: " + mode, async ({ page }) => {
      test.slow();
      if (mode === "reduce")
        await page.emulateMedia({ reducedMotion: "reduce" });
      const bytes = await readFile(modelPath);
      await mockRoomPreview(page, { avatar: true });
      await page.route("https://s3.test/**", (route) =>
        route.fulfill({
          body: bytes,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Content-Type": "model/gltf-binary",
          },
        }),
      );
      await page.goto(room);
      await expect(page.getByText("Preparing your interviewer…")).toHaveCount(
        0,
        {
          timeout: 30_000,
        },
      );
      await expect(stage(page)).toHaveAttribute("data-scene-status", "ready", {
        timeout: 30_000,
      });

      const endpoint = "http://localhost:8080/interviews/" + roomId + "/report";
      await page.route(endpoint, (route) =>
        route.fulfill({
          headers: cors,
          json: {
            success: true,
            data: {
              interview_id: roomId,
              type: "practice",
              status: "completed",
              overall_score: 74,
              started_at: "2026-11-02T08:00:00Z",
              completed_at: "2026-11-02T08:20:00Z",
              summary: "Clear and structured.",
              breakdown: null,
              questions: null,
              graded_questions: null,
            },
          },
        }),
      );
      const report = page.waitForResponse(
        (response) =>
          response.url() === endpoint && response.request().method() === "GET",
      );
      await answer(page);
      const skip = page.getByRole("button", { name: "Skip", exact: true });
      if (mode === "reduce") {
        await expect(
          page.getByText("Interview complete", { exact: true }),
        ).toBeVisible();
        await expect(skip).toHaveCount(0);
      } else {
        await expect(skip).toBeVisible();
        if (mode === "skip") await skip.click();
        else {
          await report;
          await expect(skip).toBeVisible();
          await expect(page).toHaveURL(room);
        }
      }
      await expect(page).toHaveURL("/reports/" + roomId, { timeout: 10000 });
      await report;
      await expect(page.getByText("Clear and structured.")).toBeVisible();
    });
  }
}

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
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  },
});

// Headless Chromium renders with SwiftShader, which the room rightly treats as too weak for a 3D
// room. These tests name a hardware GPU instead so the real loader and renderer run.
async function reportHardwareGpu(page: Page) {
  await page.addInitScript(() => {
    for (const context of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const getParameter = context.prototype.getParameter;
      context.prototype.getParameter = function (parameter: number) {
        return parameter === 0x9246
          ? "ANGLE (Test, Hardware GPU)"
          : getParameter.call(this, parameter);
      };
    }
  });
}

async function disableWebGL(page: Page) {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      if (kind.startsWith("webgl") || kind === "experimental-webgl")
        return null;
      return getContext.call(this, kind, ...rest);
    } as typeof getContext;
  });
}

const stage = (page: Page) =>
  page.getByRole("region", { name: "Interview room", exact: true });
const backdrop = (page: Page) =>
  page.locator('[data-slot="studio-backdrop"] img');

test("a missing WebGL context keeps Executive Prestige visible and allows the first turn", async ({
  page,
}) => {
  await disableWebGL(page);
  await mockRoomPreview(page, { avatar: true });
  await page.goto(room);
  await expect(stage(page)).toHaveAttribute("data-scene-status", "fallback");
  await expect(backdrop(page)).toHaveAttribute(
    "src",
    /executive%2Fstill\.webp/,
  );
  await expect(page.getByText("Your turn to answer")).toBeVisible();
});

test.describe("with a real interviewer", () => {
  test("camera views and the 3D room keep working together", async ({
    page,
  }) => {
    // Uploading 4K textures through SwiftShader is slow when the suite runs in parallel.
    test.slow();
    const modelPath = process.env.KAN58_VRM_PATH;
    test.skip(
      !modelPath,
      "Optional private local fixture; never commit a real VRM",
    );
    if (!modelPath) return;
    const bytes = await readFile(modelPath);
    await reportHardwareGpu(page);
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
    await expect(page.getByText("Preparing your interviewer…")).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(stage(page)).toHaveAttribute("data-scene-status", "ready", {
      timeout: 30_000,
    });
    for (const view of ["Closer", "Conversation"]) {
      await page.getByRole("button", { name: "Audio settings" }).click();
      await page.getByRole("radio", { name: view }).click();
      await page.keyboard.press("Escape");
      await expect(stage(page)).toHaveAttribute("data-scene-status", "ready");
      await expect(page.locator("canvas")).toHaveCount(1);
    }
    await expect(
      page.getByText(/3D rendering stopped|couldn't start on this device/),
    ).toHaveCount(0);
    await expect(page.locator("canvas")).toHaveCount(1);
  });
});

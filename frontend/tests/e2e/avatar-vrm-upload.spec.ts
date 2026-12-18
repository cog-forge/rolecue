import { expect, test, type Page } from "@playwright/test";
import { cors, mockAvatarApi, savedAvatar } from "./fixtures/avatar-api";

// A binary glTF with only the JSON chunk: enough for the browser's header check. The API is mocked, so
// this proves the screen and the transport order (ticket, PUT, complete), not real VRM validation.
function vrmFile(document: object, name = "mia.vrm") {
  const json = Buffer.from(JSON.stringify(document));
  const padded = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(20 + padded, 0x20);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  json.copy(bytes, 20);
  return { name, mimeType: "application/octet-stream", buffer: bytes };
}

const vrm1 = {
  asset: { version: "2.0" },
  extensions: {
    VRMC_vrm: {
      specVersion: "1.0",
      meta: {
        name: "Mia",
        authors: ["Ann"],
        licenseUrl: "https://vrm.dev/licenses/1.0/",
      },
    },
  },
};

const uploadId = "5b1c1c3a-6a0f-4f51-a9ab-0a3a34f1d001";
const storageUrl = "https://storage.test/vrm-staging";

async function setup(
  page: Page,
  complete: { status: number; code?: string; reason?: string } = {
    status: 201,
  },
) {
  const calls = {
    tickets: [] as unknown[],
    puts: 0,
    completes: [] as unknown[],
  };
  await mockAvatarApi(page, { role: "candidate", capacity: 3, items: [] });
  // Registered after the avatar mock, so these routes win for their own paths.
  await page.route("https://storage.test/**", (route) => {
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "PUT",
      "access-control-expose-headers": "ETag",
    };
    if (route.request().method() === "PUT") calls.puts++;
    return route.fulfill({
      status: route.request().method() === "PUT" ? 200 : 204,
      headers,
    });
  });
  await page.route(
    "http://localhost:8080/inventory/avatars/vrm-uploads**",
    (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: cors });
      if (request.url().endsWith("/complete")) {
        const body = request.postDataJSON() as { name: string };
        calls.completes.push(body);
        if (complete.code)
          return route.fulfill({
            status: complete.status,
            headers: cors,
            json: {
              success: false,
              error: {
                code: complete.code,
                message: complete.code,
                details: complete.reason
                  ? { reason: complete.reason }
                  : undefined,
              },
            },
          });
        return route.fulfill({
          status: 201,
          headers: cors,
          json: {
            success: true,
            data: { ...savedAvatar, name: body.name, source: "uploaded" },
          },
        });
      }
      calls.tickets.push(request.postDataJSON());
      return route.fulfill({
        status: 201,
        headers: cors,
        json: {
          success: true,
          data: {
            upload_id: uploadId,
            request: {
              URL: storageUrl,
              Method: "PUT",
              Headers: { "Content-Type": "model/gltf-binary" },
              ExpiresAt: new Date(Date.now() + 900_000).toISOString(),
            },
          },
        },
      });
    },
  );
  await page.goto("/avatar-studio/upload");
  return calls;
}

test("uploads a VRM straight to storage and completes it with the details", async ({
  page,
}) => {
  const calls = await setup(page);
  await page.locator("#vrm-file").setInputFiles(vrmFile(vrm1));
  await expect(
    page.getByRole("form", { name: "Avatar details" }),
  ).toBeVisible();
  // The licence and the model's own name are read from the file before anything is uploaded.
  await expect(page.getByRole("link", { name: /licence/i })).toHaveAttribute(
    "href",
    "https://vrm.dev/licenses/1.0/",
  );
  await expect(page.getByLabel("Avatar name")).toHaveValue("Mia");
  await expect(page.getByText("no lip-sync expressions")).toBeVisible();
  expect(calls.tickets).toHaveLength(0);

  await page.getByRole("button", { name: /Supportive/ }).click();
  // Saving needs the owner's confirmation; without it nothing is uploaded.
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(page.getByText("Confirm this before saving.")).toBeVisible();
  expect(calls.tickets).toHaveLength(0);
  await page
    .getByRole("checkbox", { name: "I have the right to use this model." })
    .click();
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(
    page.getByRole("heading", { name: "Mia is ready" }),
  ).toBeVisible();

  expect(calls.tickets).toEqual([
    { content_type: "model/gltf-binary", size_bytes: expect.any(Number) },
  ]);
  expect(calls.puts).toBe(1);
  expect(calls.completes).toEqual([
    {
      name: "Mia",
      personality: expect.stringContaining("Patient"),
      rights_confirmed: true,
    },
  ]);
});

test("refuses a VRM 0.x model in the browser, before any upload", async ({
  page,
}) => {
  const calls = await setup(page);
  await page
    .locator("#vrm-file")
    .setInputFiles(vrmFile({ extensions: { VRM: { specVersion: "0.0" } } }));
  await expect(
    page.getByRole("alert").filter({ hasText: "VRM 0.x" }),
  ).toBeVisible();
  await expect(page.getByRole("form", { name: "Avatar details" })).toHaveCount(
    0,
  );
  expect(calls.tickets).toHaveLength(0);
});

test("explains why the API refused the model", async ({ page }) => {
  const calls = await setup(page, {
    status: 422,
    code: "AVATAR_VRM_INVALID",
    reason: "missing_humanoid_bone",
  });
  await page.locator("#vrm-file").setInputFiles(vrmFile(vrm1));
  await page.getByLabel("Avatar name").fill("Mia");
  await page.getByRole("button", { name: /Supportive/ }).click();
  await page
    .getByRole("checkbox", { name: "I have the right to use this model." })
    .click();
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "missing part of the humanoid skeleton" }),
  ).toBeVisible();
  // The form is still there with the file, so the person can pick another one.
  await expect(
    page.getByRole("button", { name: "Choose another file" }),
  ).toBeVisible();
  expect(calls.completes).toHaveLength(1);
});

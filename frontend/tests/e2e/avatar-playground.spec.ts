import { test, expect } from "@playwright/test";

// Private VRMs must stay out of Playwright artifacts, even on failure.
test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  launchOptions: {
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  },
});

const path = "/dev/avatar-playground";
const origin = process.env.PLAYGROUND_DEV_URL;
const files = [process.env.PLAYGROUND_VRM_A, process.env.PLAYGROUND_VRM_B];

test("playground is unavailable in production", async ({ request }) => {
  test.skip(!!origin);
  expect((await request.get(path)).status()).toBe(404);
  expect((await request.get("/dev/room")).status()).toBe(404);
  expect(
    (
      await request.get(path + "/model/12345678-1234-4234-8234-123456789001")
    ).status(),
  ).toBe(404);
});

test("compare two private VRMs with the shipped motions and local audio", async ({
  page,
}) => {
  test.skip(
    !origin || files.some((file) => !file),
    "Requires a running dev server and two local VRMs",
  );
  test.setTimeout(120000);
  const stamp = new Date().toISOString();
  const items = files.map((_, i) => ({
    id: `12345678-1234-4234-8234-12345678900${i}`,
    name: "Sample " + i,
    personality: "Example",
    created_at: stamp,
    updated_at: stamp,
  }));
  const unexpected: string[] = [];
  page.on("console", (msg) => {
    if (
      /THREE.WebGLProgram: Shader Error|VALIDATE_STATUS false/.test(msg.text())
    )
      unexpected.push(msg.text());
  });
  page.on("pageerror", (e) => unexpected.push(e.message));
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const reply = (data: unknown) =>
      route.fulfill({ json: { success: true, data } });
    if (p.endsWith("/auth/me"))
      return reply({
        id: items[0].id,
        email: "dev@example.com",
        full_name: "Dev",
        role: "candidate",
        email_verified: true,
        is_locked: false,
        onboarding_role_selected: true,
        onboarding_completed: true,
      });
    if (p.endsWith("/inventory/avatars"))
      return reply({ items, pagination: { offset: 0, limit: 12, total: 2 } });
    const index = items.findIndex(
      (item, i) =>
        p === path + "/model/" + item.id ||
        p === path + "/model/" + (i ? "after" : "before"),
    );
    if (index >= 0 && req.method() === "GET")
      return route.fulfill({
        path: files[index],
        contentType: "application/octet-stream",
      });
    if (
      /\/(tts|interviews?|sessions?)(\/|$)/.test(p) ||
      (req.method() !== "GET" && !p.startsWith("/_next"))
    )
      unexpected.push(p);
    return route.continue();
  });
  await page.goto(origin + path);
  const stats = page.getByText(
    /FPS .* ms .* [1-9]\d* triangles .* [1-9]\d* draw calls/,
  );
  await expect(stats).toHaveCount(2, { timeout: 60000 });
  console.log(await stats.allTextContents());
  for (const name of [
    "idle",
    "nod",
    "explain_hand",
    "lean_in",
    "greet",
    "listen",
    "thinking",
  ]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByText(new RegExp("^" + name + " · .* s")),
    ).toBeVisible({ timeout: 15000 });
  }
  await page.getByRole("slider").first().press("Home");
  await page.getByText("Sao chép A → B").click();
  await expect(page.getByRole("slider", { name: /Happy/ }).last()).toHaveValue(
    "0",
  );
  await page.locator("audio").evaluate((el) => {
    if (el instanceof HTMLAudioElement) return el.play();
  });
  await expect(page.getByText(/(wlipsync|amplitude) · ready/)).toBeVisible();
  await page.getByRole("combobox").last().selectOption(items[0].id);
  await expect(stats).toHaveCount(2, { timeout: 20000 });
  await page.goto(origin + path + "?compare=1");
  await expect(stats).toHaveCount(2, { timeout: 30000 });
  await expect(
    page.getByRole("button", { name: "Chạy chuyển động" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Biểu cảm lúc nghỉ" }).click();
  for (const side of ["A", "B"]) {
    const panel = page.getByRole("group", { name: side, exact: true });
    await expect(panel.getByRole("slider", { name: /Relaxed/ })).toHaveValue(
      "0.1",
    );
    await expect(panel.getByRole("slider", { name: /Happy/ })).toHaveValue(
      "0.15",
    );
  }
  const zoom = page.getByRole("slider", { name: /Camera zoom/ });
  await zoom.last().press("Home");
  await page.getByRole("button", { name: "Đặt lại" }).click();
  await expect(zoom.first()).toHaveValue("1.8");
  await expect(zoom.last()).toHaveValue("1.8");
  await page.getByRole("button", { name: "thinking", exact: true }).click();
  await page.getByRole("button", { name: "Hạ tay", exact: true }).click();
  await expect(page.getByRole("button", { name: "Đưa tay lên" })).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("both rooms open, a local avatar walks through every state and leaves the chair", async ({
  page,
}) => {
  test.skip(
    !origin || files.some((file) => !file),
    "Requires dev server and two local VRMs",
  );
  test.setTimeout(180000);
  page.setDefaultTimeout(30000);
  await page.setViewportSize({ width: 720, height: 600 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (/Shader Error|VALIDATE_STATUS false/.test(m.text()))
      errors.push(m.text());
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const time = page.getByRole("slider", { name: "Thời gian" });
  const assets = page.waitForResponse((r) =>
    r.url().endsWith("/rooms/executive/light.webp"),
  );
  await page.goto(origin + "/dev/room");
  expect((await assets).ok()).toBeTruthy();
  const input = page.locator("input[type=file]");
  await input.setInputFiles({
    name: "invalid.vrm",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("bad asset"),
  });
  await expect(page.getByText("Không đọc được avatar.")).toBeVisible();
  for (const [index, file] of files.entries()) {
    await input.setInputFiles(file!);
    await expect(button("Nói")).toBeVisible();
    if (index)
      await page
        .getByRole("combobox", { name: "Phòng phỏng vấn" })
        .selectOption({ label: "Silicon Valley" });
    await button("Mở cửa").click();
    await expect(time).toHaveValue("2.5");
    await button("Phát từ đầu").click();
    await expect
      .poll(async () => Number(await time.inputValue()), { timeout: 60000 })
      .toBe(8.4);
    for (const mood of ["Nói", "Nghe", "Ghi chú", "Tạm biệt", "Chờ"]) {
      await button(mood).click();
      await expect(button(mood)).toHaveAttribute("aria-pressed", "true");
    }
    await button("Phòng trống").click();
    await expect(button("Nói")).toHaveCount(0);
  }
  await expect(page.locator("canvas")).toHaveCount(1);
  expect(errors).toEqual([]);
});

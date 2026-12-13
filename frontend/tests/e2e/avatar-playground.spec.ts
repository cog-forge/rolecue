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
      "0.2",
    );
    await expect(panel.getByRole("slider", { name: /Happy/ })).toHaveValue("0");
  }
  const zoom = page.getByRole("slider", { name: /Camera zoom/ });
  await zoom.last().press("Home");
  await page.getByRole("button", { name: "Đặt lại" }).click();
  await expect(zoom.first()).toHaveValue("1.8");
  await expect(zoom.last()).toHaveValue("1.8");
  await page.getByRole("button", { name: "Toàn thân" }).click();
  const timeline = page.getByRole("slider", { name: "Thời gian toàn thân" });
  await expect(timeline).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: "Ngồi phỏng vấn" }).click();
  await expect
    .poll(async () => Number(await timeline.inputValue()))
    .toBeCloseTo(433 / 30, 2);
  await page.getByRole("button", { name: "Bước đi" }).click();
  await expect(timeline).toHaveValue("4");
  await page.getByRole("button", { name: "thinking", exact: true }).click();
  await expect(timeline).toHaveCount(0);
  await page.getByRole("button", { name: "Hạ tay", exact: true }).click();
  await expect(page.getByRole("button", { name: "Đưa tay lên" })).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("review the standalone office, swap local avatars and clear the chair", async ({
  page,
}) => {
  test.skip(
    !origin || files.some((file) => !file),
    "Requires dev server and two local VRMs",
  );
  test.setTimeout(120000);
  await page.setViewportSize({ width: 810, height: 660 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (/Shader Error|VALIDATE_STATUS false/.test(m.text()))
      errors.push(m.text());
  });
  const assets = page.waitForResponse((r) =>
    r.url().endsWith("/rooms/executive/room.glb"),
  );
  await page.goto(origin + "/dev/room");
  expect((await assets).ok()).toBeTruthy();
  const angle = page.getByRole("button", { name: "Toàn cảnh" });
  await angle.click();
  await expect(angle).toHaveAttribute("aria-pressed", "true");
  const input = page.locator("input[type=file]");
  for (const file of files) {
    await input.setInputFiles(file!);
    await page
      .getByRole("button", { name: "Phát từ đầu" })
      .click({ timeout: 30000 });
    await expect
      .poll(async () => Number(await page.getByRole("slider").inputValue()), {
        timeout: 30000,
      })
      .toBeGreaterThan(0);
    await page.getByRole("button", { name: "Ngồi phỏng vấn" }).click();
    await expect(
      page.getByRole("button", { name: "Ứng viên" }),
    ).toHaveAttribute("aria-pressed", "true");
    for (const [name, start] of [
      ["Qua cửa", 1],
      ["Suy nghĩ", 15],
      ["Ghi chú", 21],
    ] as const) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect
        .poll(async () => Number(await page.getByRole("slider").inputValue()))
        .toBeGreaterThan(start);
    }
    await page.getByRole("button", { name: "Mặt bàn" }).click();
    await page.getByRole("button", { name: "Tay nắm" }).click();
    await expect
      .poll(async () => Number(await page.getByRole("slider").inputValue()))
      .toBeCloseTo(0.68, 1);
    await page.getByRole("button", { name: "Phòng trống" }).click();
    await expect(page.getByRole("slider")).toHaveCount(0);
  }
  await expect(page.locator("canvas")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("first-person intro supports storyboard, skip, replay and reduced motion", async ({
  page,
}) => {
  test.skip(!origin || !files[0], "Requires dev server and a local VRM");
  test.setTimeout(180000);
  page.setDefaultTimeout(30000);
  await page.setViewportSize({ width: 720, height: 600 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(origin + "/dev/room");
  const input = page.locator("input[type=file]");
  const start = button("Bắt đầu phỏng vấn");
  await expect(start).toBeDisabled();
  await input.setInputFiles({
    name: "invalid.vrm",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("bad asset"),
  });
  await expect(
    page.getByText("Không tải được avatar hoặc chuyển động."),
  ).toBeVisible({ timeout: 30000 });
  await input.setInputFiles(files[0]!);
  await page.getByRole("combobox", { name: "Chất lượng" }).selectOption("low");
  const voice = page.waitForResponse((r) =>
    r.url().endsWith("/intro/hello.mp3"),
  );
  await start.click();
  expect((await voice).ok()).toBeTruthy();
  await button("Storyboard").click();
  await button("Chào hỏi").click();
  await expect(page.getByRole("slider")).toHaveValue("10.1");
  await button("Tiếp tục").click();
  await expect
    .poll(async () => Number(await page.getByRole("slider").inputValue()), {
      timeout: 30000,
    })
    .toBeGreaterThan(10.1);
  await button("Tạm dừng").click();
  await expect(button("Tiếp tục")).toBeVisible();
  await button("Tắt âm thanh").click();
  await button("Bật âm thanh").click();
  await button("Phát lại").click();
  await button("Bỏ qua").click();
  await expect(page.getByRole("slider")).toHaveValue("16");
  await button("Ghi chú").click();
  await button("Phòng mẫu").click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/intro/*.mp3", (route) => route.abort());
  await start.click();
  await expect(button("Ghi chú")).toBeVisible({ timeout: 30000 });
  await expect(button("Bỏ qua")).toHaveCount(0);
  await expect(button("Storyboard")).toHaveCount(0);
  await button("Phòng mẫu").click();
  await expect(start).toBeEnabled({ timeout: 30000 });
  expect(errors).toEqual([]);
});

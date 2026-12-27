import { expect, test, type Page } from "@playwright/test";

// Scrolls to a share of a tall section: 0 is its start, 1 its end.
async function scrollInto(page: Page, id: string, share: number) {
  // The page arrives in a hidden part first and has no height until it is shown.
  // For a moment both copies are there, so wait for one.
  await expect(page.locator(`#${id}`)).toHaveCount(1);
  await expect(page.locator(`#${id}`)).toBeVisible();
  await page.evaluate(
    ([target, part]) => {
      const box = document.getElementById(target)!.getBoundingClientRect();
      window.scrollTo(
        0,
        window.scrollY + box.top + (box.height - window.innerHeight) * part,
      );
    },
    [id, share] as const,
  );
}

test.describe("landing", () => {
  test("dives through a practice session and back up", async ({ page }) => {
    await page.goto("/");
    const gauge = page.getByRole("navigation", {
      name: "Steps of a practice session",
    });
    await scrollInto(page, "how", 0.11);
    await expect(gauge.locator("[aria-current]")).toHaveAccessibleName(
      "Bring the job posting",
    );

    // The gauge goes to a stop; its picture and words come to the front.
    await gauge.getByRole("button", { name: "See what was missing" }).click();
    await expect(gauge.locator("[aria-current]")).toHaveAccessibleName(
      "See what was missing",
    );
    await expect(
      page.getByRole("img", { name: "The report after a practice session" }),
    ).toBeVisible();
  });

  test("plays the opening scene with the scroll", async ({ page }) => {
    const frames: string[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/landing/film/") && response.ok())
        frames.push(new URL(response.url()).pathname);
    });
    await page.goto("/");
    expect(frames).toEqual([]);

    await scrollInto(page, "room", 0.3);
    await expect(page.getByText("The door opens.")).toHaveCSS("opacity", "1");
    const picture = () =>
      page.locator("#room canvas").evaluate((element) => {
        const canvas = element as HTMLCanvasElement;
        const { data } = canvas
          .getContext("2d")!
          .getImageData(canvas.width / 2, canvas.height / 2, 60, 60);
        return data.reduce((sum, value) => sum + value, 0);
      });
    // A canvas that nothing was drawn on adds up to 0.
    await expect.poll(picture).toBeGreaterThan(0);
    const door = await picture();

    await scrollInto(page, "room", 0.96);
    await expect(page.getByText("Here we go.")).toHaveCSS("opacity", "1");
    await expect.poll(picture).not.toBe(door);
    expect(frames.every((path) => path.includes("/wide/"))).toBe(true);
  });

  test("changes the room with the keyboard", async ({ page }) => {
    await page.goto("/");
    const slider = page.getByRole("slider", {
      name: "Drag to change the room",
    });
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveAttribute(
      "aria-valuetext",
      "51% Executive room",
    );
  });

  test("shows a still picture instead of the film when motion is reduced", async ({
    page,
  }) => {
    let film = 0;
    page.on("request", (request) => {
      if (request.url().includes("/landing/film/")) film++;
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await scrollInto(page, "room", 0);
    await expect(
      page.locator("#room").getByRole("img", { name: /through the candidate/ }),
    ).toBeVisible();
    await expect(page.locator("#room canvas")).toBeHidden();
    expect(film).toBe(0);
  });

  test("fits a phone and loads the film made for it", async ({ page }) => {
    const frames: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/landing/film/")) frames.push(request.url());
    });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Start now" })).toBeInViewport({
      ratio: 1,
    });
    await scrollInto(page, "room", 0.3);
    await expect.poll(() => frames.length).toBeGreaterThan(0);
    expect(frames.every((url) => url.includes("/tall/"))).toBe(true);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
  });
});

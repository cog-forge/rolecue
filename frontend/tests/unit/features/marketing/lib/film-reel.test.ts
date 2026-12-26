import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FilmReel } from "@/features/marketing/lib/film-reel";

const film = { folder: "/film", count: 40 };
const other = { folder: "/other", count: 20 };

// A decoded frame remembers its file, so a test can see which one was drawn.
let drawn: string[] = [];
let closed = 0;
let canvas: HTMLCanvasElement;
let requested: string[] = [];

beforeEach(() => {
  drawn = [];
  closed = 0;
  requested = [];
  canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockReturnValue({
    drawImage: (bitmap: { name: string }) => drawn.push(bitmap.name),
  } as unknown as CanvasRenderingContext2D & ImageBitmapRenderingContext);
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      requested.push(url);
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(url) });
    }),
  );
  vi.stubGlobal("createImageBitmap", (name: string) =>
    Promise.resolve({
      name,
      width: 1920,
      height: 1080,
      close: () => closed++,
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

it("downloads each frame once and draws the wanted one", async () => {
  const reel = new FilmReel(canvas, vi.fn());
  reel.load(film, 1);
  reel.load(film, 1);
  reel.show(0.5);
  await settle();
  expect(requested).toHaveLength(film.count);
  expect(new Set(requested).size).toBe(film.count);
  expect(drawn.at(-1)).toBe("/film/020.avif");
});

it("keeps only the frames near the current one decoded", async () => {
  const reel = new FilmReel(canvas, vi.fn());
  reel.load(film, 1);
  for (const share of [0, 0.25, 0.5, 0.75, 1]) {
    reel.show(share);
    await settle();
  }
  expect(closed).toBeGreaterThan(20);
  expect(drawn.at(-1)).toBe("/film/039.avif");
});

it("starts over with the other film when the phone is turned", async () => {
  const reel = new FilmReel(canvas, vi.fn());
  reel.load(film, 1);
  await settle();
  reel.load(other, 1);
  reel.show(1);
  await settle();
  expect(drawn.at(-1)).toBe("/other/019.avif");
});

it("skips a frame that did not arrive", async () => {
  vi.stubGlobal("fetch", (url: string) =>
    url.endsWith("020.avif")
      ? Promise.reject(new Error("offline"))
      : Promise.resolve({ ok: true, blob: () => Promise.resolve(url) }),
  );
  const fail = vi.fn();
  const reel = new FilmReel(canvas, fail);
  reel.load(film, 1);
  reel.show(0.5);
  await settle();
  expect(drawn.at(-1)).toMatch(/0(19|21)\.avif/);
  expect(fail).not.toHaveBeenCalled();
});

it.each([
  ["no frame arrives", () => vi.stubGlobal("fetch", () => Promise.reject())],
  [
    "the browser cannot decode them",
    () => vi.stubGlobal("createImageBitmap", () => Promise.reject()),
  ],
])("reports when %s", async (_, breakIt) => {
  breakIt();
  const fail = vi.fn();
  const reel = new FilmReel(canvas, fail);
  reel.load(film, 1);
  await settle();
  expect(fail).toHaveBeenCalled();
});

it("stops when the page is left", async () => {
  const fail = vi.fn();
  const reel = new FilmReel(canvas, fail);
  reel.load(film, 1);
  reel.dispose();
  await settle();
  expect(drawn).toEqual([]);
  expect(fail).not.toHaveBeenCalled();
});

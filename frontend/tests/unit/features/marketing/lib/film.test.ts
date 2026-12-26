import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  captionAt,
  coverRect,
  filmProgress,
  framesAround,
  frameUrl,
  HELLO_AT,
  loadOrder,
  nearestFrame,
  pickFilm,
} from "@/features/marketing/lib/film";

const publicFolder = join(process.cwd(), "public");

describe("the frames on disk", () => {
  it.each([
    ["a laptop", 1440, 880],
    ["a phone held upright", 390, 800],
  ])("has every frame of the film for %s and no other file", (_, w, h) => {
    const film = pickFilm(w, h);
    for (let frame = 0; frame < film.count; frame++)
      expect(existsSync(join(publicFolder, frameUrl(film, frame)))).toBe(true);
    expect(readdirSync(join(publicFolder, film.folder))).toHaveLength(
      film.count,
    );
  });

  it("gives a phone fewer frames, and the wide ones when it is turned", () => {
    expect(pickFilm(390, 800).count).toBeLessThan(pickFilm(1440, 880).count);
    expect(pickFilm(800, 390)).toBe(pickFilm(1440, 880));
  });
});

describe("loadOrder", () => {
  it("loads every frame once, the ends and a rough outline first", () => {
    const order = loadOrder(143);
    expect(order).toHaveLength(143);
    expect(new Set(order).size).toBe(143);
    expect(order.slice(0, 3)).toEqual([0, 16, 32]);
    expect(order.indexOf(142)).toBeLessThan(12);
  });

  it("stops at the rough outline for a visitor who saves data", () => {
    const order = loadOrder(143, 4);
    expect(order.length).toBeLessThan(40);
    expect(order).toContain(142);
  });
});

describe("finding a frame", () => {
  it("lists the neighbours nearest first, inside the film", () => {
    expect(framesAround(1, 10, 2)).toEqual([1, 2, 0, 3]);
  });

  it("falls back to the closest frame that is ready", () => {
    const ready = new Set([0, 16, 32]);
    expect(nearestFrame(20, 143, (frame) => ready.has(frame))).toBe(16);
    expect(nearestFrame(20, 143, () => false)).toBe(-1);
  });
});

describe("the timing of the scene", () => {
  it("opens the picture before the scene starts and rests at its end", () => {
    expect(filmProgress(0.05)).toBe(0);
    expect(filmProgress(0.96)).toBe(1);
  });

  it("changes the line in the order of the scene", () => {
    expect([0, 0.05, 0.15, 0.4, 0.6, 1].map(captionAt)).toEqual([
      -1, 0, 1, 2, 3, 4,
    ]);
  });

  it("says hello while the line says so", () => {
    expect(captionAt(HELLO_AT)).toBe(3);
  });
});

it("covers the box and centres what it cuts", () => {
  expect(
    coverRect({ width: 1920, height: 1080 }, { width: 960, height: 1080 }),
  ).toEqual({ x: -480, y: 0, width: 1920, height: 1080 });
});

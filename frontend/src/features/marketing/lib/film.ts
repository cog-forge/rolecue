import { clamp } from "./scroll-math";

/**
 * The opening scene of the app's own 3D room, as still frames that follow the scroll. `wide` is 1920x1080. `tall` is
 * the middle of the same frames for phones held upright, every second one, so a phone loads about a quarter as much.
 */
export type FilmSet = { folder: string; count: number };

const WIDE: FilmSet = { folder: "/landing/film/wide", count: 143 };
const TALL: FilmSet = { folder: "/landing/film/tall", count: 72 };

export const pickFilm = (width: number, height: number) =>
  width / height <= 0.6 ? TALL : WIDE;

export const frameUrl = (film: FilmSet, frame: number) =>
  `${film.folder}/${String(frame).padStart(3, "0")}.avif`;

/** The scene plays between these shares of the section's scroll; the rest opens and closes the picture. */
const PLAY_FROM = 0.1;
const PLAY_FOR = 0.84;

export const filmProgress = (progress: number) =>
  clamp((progress - PLAY_FROM) / PLAY_FOR, 0, 1);

/** The share of the scene at which each line appears: the desk, the door, the walk, the greeting, the seat. */
const CAPTIONS_AT = [0.02, 0.106, 0.211, 0.577, 0.845];

export const captionAt = (played: number) =>
  CAPTIONS_AT.findLastIndex((from) => played >= from);

/** The share of the scene at which the interviewer says hello. */
export const HELLO_AT = 0.585;

/**
 * A few frames spread over the whole scene first, then the ones between them, so the scene can be scrolled through
 * long before every frame has arrived. `finest` leaves the last rounds out for a visitor who saves data.
 */
export function loadOrder(count: number, finest = 1) {
  const order = new Set<number>();
  for (const step of [16, 8, 4, 2, 1]) {
    if (step < finest) break;
    for (let frame = 0; frame < count; frame += step) order.add(frame);
    order.add(count - 1);
  }
  return [...order];
}

/** The frames to have ready around the one on screen, nearest first. */
export function framesAround(frame: number, count: number, reach: number) {
  const frames = [frame];
  for (let away = 1; away <= reach; away++)
    frames.push(frame + away, frame - away);
  return frames.filter((index) => index >= 0 && index < count);
}

/** The frame closest to the wanted one among those that pass, or -1. */
export function nearestFrame(
  wanted: number,
  count: number,
  passes: (frame: number) => boolean,
) {
  return framesAround(wanted, count, count).find(passes) ?? -1;
}

/** Fills the box with the picture, cutting what sticks out, like object-fit: cover. */
export function coverRect(
  picture: { width: number; height: number },
  box: { width: number; height: number },
) {
  const scale = Math.max(
    box.width / picture.width,
    box.height / picture.height,
  );
  const width = picture.width * scale;
  const height = picture.height * scale;
  return {
    x: (box.width - width) / 2,
    y: (box.height - height) / 2,
    width,
    height,
  };
}

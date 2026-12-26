import {
  coverRect,
  framesAround,
  frameUrl,
  loadOrder,
  nearestFrame,
  type FilmSet,
} from "./film";

const DOWNLOADS = 6;
const DECODES = 3;
/** Frames decoded ahead on each side of the one on screen, and how many stay decoded: a wide frame is 8 MB of memory. */
const REACH = 6;
const KEEP = 16;

/**
 * Plays a film on a canvas from still frames, one for each step of the scroll. The files stay in memory as they were
 * downloaded and only the frames near the current one are decoded, off the main thread. Until the wanted frame is
 * ready the closest one stands in.
 */
export class FilmReel {
  private film: FilmSet | null = null;
  private files = new Map<number, Blob>();
  private frames = new Map<number, ImageBitmap>();
  private decoding = new Set<number>();
  private download: AbortController | null = null;
  private wanted = 0;
  private drawn = -1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** The browser cannot show the frames: the page falls back to a picture. */
    private readonly onFail: () => void,
  ) {}

  /** Starts downloading. The same film again does nothing; another one, after the phone is turned, replaces it. */
  load(film: FilmSet, finest: number) {
    if (this.film === film) return;
    this.dispose();
    this.film = film;
    const download = new AbortController();
    this.download = download;
    const order = loadOrder(film.count, finest);
    const next = async (): Promise<void> => {
      const frame = order.shift();
      if (frame === undefined || download.signal.aborted) return;
      try {
        const response = await fetch(frameUrl(film, frame), {
          signal: download.signal,
        });
        if (response.ok) {
          const file = await response.blob();
          if (download.signal.aborted) return;
          this.files.set(frame, file);
          this.decode();
        }
      } catch {
        // One frame that did not arrive: its neighbours stand in.
      }
      return next();
    };
    const lines = Array.from({ length: DOWNLOADS }, next);
    void Promise.all(lines).then(() => {
      if (!download.signal.aborted && this.files.size === 0) this.onFail();
    });
  }

  /** Shows the frame at this share of the film, 0 to 1. */
  show(share: number) {
    if (!this.film) return;
    this.wanted = Math.round(share * (this.film.count - 1));
    this.draw();
    this.decode();
  }

  /** Fits the canvas to its place on the page. */
  resize() {
    const sharpness = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = Math.round(this.canvas.clientWidth * sharpness);
    this.canvas.height = Math.round(this.canvas.clientHeight * sharpness);
    this.drawn = -1;
    this.draw();
  }

  dispose() {
    this.download?.abort();
    this.frames.forEach((frame) => frame.close());
    this.frames.clear();
    this.files.clear();
    this.decoding.clear();
    this.film = null;
    this.drawn = -1;
  }

  private decode() {
    const { film, download } = this;
    if (!film || !download) return;
    const closest = nearestFrame(this.wanted, film.count, (frame) =>
      this.files.has(frame),
    );
    const queue = [
      closest,
      ...framesAround(this.wanted, film.count, REACH),
    ].filter((frame) => !this.frames.has(frame) && !this.decoding.has(frame));
    for (const frame of new Set(queue)) {
      const file = this.files.get(frame);
      if (!file) continue;
      if (this.decoding.size >= DECODES) return;
      this.decoding.add(frame);
      void createImageBitmap(file)
        .then((bitmap) => {
          if (download.signal.aborted) return bitmap.close();
          this.decoding.delete(frame);
          this.frames.set(frame, bitmap);
          this.trim();
          this.draw();
          this.decode();
        })
        .catch(() => {
          if (!download.signal.aborted) this.onFail();
        });
    }
  }

  private trim() {
    const farthestFirst = [...this.frames.keys()].sort(
      (a, b) => Math.abs(b - this.wanted) - Math.abs(a - this.wanted),
    );
    for (const frame of farthestFirst.slice(
      0,
      Math.max(0, farthestFirst.length - KEEP),
    )) {
      this.frames.get(frame)?.close();
      this.frames.delete(frame);
    }
  }

  private draw() {
    if (!this.film) return;
    const frame = nearestFrame(this.wanted, this.film.count, (index) =>
      this.frames.has(index),
    );
    const bitmap = this.frames.get(frame);
    const context = this.canvas.getContext("2d");
    if (!bitmap || !context || frame === this.drawn) return;
    this.drawn = frame;
    const { x, y, width, height } = coverRect(bitmap, this.canvas);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, x, y, width, height);
  }
}

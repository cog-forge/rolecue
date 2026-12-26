// A voice drawn as a ribbon of fine lines, after "Vocal Ribbon" in Fragma UI (github.com/minh-kendo25/Fragma-UI, MIT).

export type Ribbon = {
  /** How much the person had to say, 0 to 1: more waves, and taller ones. */
  substance: number;
  color: string;
  /** Moves each person's ribbon away from the others. */
  phase: number;
};

const LINES = 26;
const STEP = 8;

/** The height of one line of the ribbon at `along` (0 to 1), as a share of the ribbon's amplitude. */
export function ribbonHeight(
  { substance, phase }: Ribbon,
  line: number,
  along: number,
  seconds: number,
) {
  // The syllables: louder and softer along the line.
  const talk =
    0.3 +
    0.7 * Math.abs(Math.sin(along * 8 * substance + phase * 2 - seconds * 0.6));
  const wave = Math.sin(
    along * (5 + substance * 6) +
      line * 0.11 +
      seconds * (1.1 + phase * 0.2) +
      phase,
  );
  // Every line meets the others at both ends.
  const pinch = Math.sin(along * Math.PI) ** 0.6;
  return wave * pinch * talk * (1 - line / 34);
}

export function drawRibbon(
  context: CanvasRenderingContext2D,
  ribbon: Ribbon,
  size: { width: number; height: number },
  loudness: number,
  seconds: number,
) {
  const { width, height } = size;
  const amplitude = height * 0.52 * loudness * (0.5 + ribbon.substance * 0.5);
  context.clearRect(0, 0, width, height);
  context.lineWidth = 1.3;
  context.strokeStyle = ribbon.color;
  for (let line = 0; line < LINES; line++) {
    context.globalAlpha = 0.22 + 0.6 * (line / LINES);
    context.beginPath();
    for (let x = 0; x <= width; x += STEP) {
      const y =
        height / 2 + ribbonHeight(ribbon, line, x / width, seconds) * amplitude;
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }
}

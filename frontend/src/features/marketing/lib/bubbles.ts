export type Bubble = { x: number; y: number; radius: number; speed: number };

export function makeBubbles(
  count: number,
  width: number,
  height: number,
  random: () => number = Math.random,
): Bubble[] {
  return Array.from({ length: count }, () => ({
    x: random() * width,
    y: random() * height,
    // Mostly small ones, with a few large ones.
    radius: 1.5 + random() ** 3 * 13,
    speed: 0.3 + random(),
  }));
}

/** Bubbles rise by themselves, faster while the page dives, and come back in at the other edge. */
export function moveBubble(
  bubble: Bubble,
  time: number,
  dive: number,
  height: number,
) {
  bubble.y -= bubble.speed * 0.9 + dive * bubble.radius * 1.2;
  bubble.x += Math.sin(time / 1400 + bubble.radius * 9) * 0.25;
  if (bubble.y < -30) bubble.y = height + 20;
  else if (bubble.y > height + 40) bubble.y = -20;
}

export function drawBubble(
  context: CanvasRenderingContext2D,
  { x, y, radius }: Bubble,
) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.strokeStyle = "rgb(255 255 255 / 50%)";
  context.lineWidth = 1.4;
  context.stroke();
  if (radius <= 5) return;
  // The glint on the larger ones.
  context.beginPath();
  context.arc(
    x - radius * 0.35,
    y - radius * 0.35,
    radius * 0.2,
    0,
    Math.PI * 2,
  );
  context.fillStyle = "rgb(255 255 255 / 70%)";
  context.fill();
}

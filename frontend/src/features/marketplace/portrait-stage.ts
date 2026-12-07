// The warm studio backdrop the demo previews were composed on, so every marketplace card has the same look.
const stageSrc = "/images/avatar-studio/warm-stage-portrait.webp";

/** The part of a source image, centered, that fills a target of the given size without distortion. */
export function coverCrop(
  source: { width: number; height: number },
  target: { width: number; height: number },
) {
  const scale = Math.max(
    target.width / source.width,
    target.height / source.height,
  );
  const width = target.width / scale;
  const height = target.height / scale;
  return {
    x: (source.width - width) / 2,
    y: (source.height - height) / 2,
    width,
    height,
  };
}

async function loadStage(signal: AbortSignal) {
  const response = await fetch(stageSrc, { signal });
  if (!response.ok) throw new Error("Preview backdrop unavailable");
  return createImageBitmap(await response.blob());
}

/** Puts a transparent portrait on the studio backdrop and returns the result as a WebP blob. */
export async function composeOnStage(
  portrait: Blob,
  signal: AbortSignal,
  quality = 0.88,
) {
  const [stage, figure] = await Promise.all([
    loadStage(signal),
    createImageBitmap(portrait),
  ]);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = figure.width;
    canvas.height = figure.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    const crop = coverCrop(stage, figure);
    context.drawImage(
      stage,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    context.drawImage(figure, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob && blob.type === "image/webp"
            ? resolve(blob)
            : reject(new Error("Preview encoding failed")),
        "image/webp",
        quality,
      ),
    );
  } finally {
    stage.close();
    figure.close();
  }
}

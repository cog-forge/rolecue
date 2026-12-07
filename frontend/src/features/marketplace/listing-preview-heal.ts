import { renderAvatarPortraitBlob } from "@/components/avatar-viewer/render-portrait";
import { getAvatar } from "@/features/avatar/api/inventory";
import { getPreviewSource, saveListingPreview } from "./api/marketplace";
import { composeOnStage } from "./portrait-stage";

// Renders go through one queue: each downloads a model and the portrait renderer is shared, so a page of
// listings must not start them all at once. A listing already being rendered shares that run.
let queue: Promise<unknown> = Promise.resolve();
const running = new Map<string, Promise<boolean>>();

async function renderAndSave(listingId: string, signal: AbortSignal) {
  const { avatar_id } = await getPreviewSource(listingId, signal);
  const avatar = await getAvatar(avatar_id, signal);
  const portrait = await renderAvatarPortraitBlob(
    {
      url: avatar.model_access.url,
      method: avatar.model_access.method,
      headers: avatar.model_access.headers,
      expiresAt: avatar.model_access.expires_at,
    },
    signal,
  );
  await saveListingPreview(
    listingId,
    await composeOnStage(portrait, signal),
    signal,
  );
}

/**
 * Renders the preview of one of the caller's own listings from their avatar in this browser and saves it,
 * so the card shows an image. It resolves true once the image is stored and false when it could not be made
 * (no WebGL, the avatar is gone, the network failed): a missing preview is cosmetic, never an error to show.
 */
export function healListingPreview(listingId: string): Promise<boolean> {
  const active = running.get(listingId);
  if (active) return active;
  const run = queue
    .then(() => renderAndSave(listingId, new AbortController().signal))
    .then(
      () => true,
      () => false,
    )
    .finally(() => running.delete(listingId));
  queue = run;
  running.set(listingId, run);
  return run;
}

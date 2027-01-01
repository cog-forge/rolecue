import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { z } from "zod";

// What this browser remembers about someone's job hunt: saved jobs. It stays on the device,
// because the API has no place for it; every reader copes with it being empty, blocked or edited by hand.
const MAX_SAVED = 50;

const memorySchema = z.object({
  saved: z.array(z.uuid()).catch([]),
});
export type JobMemory = Readonly<z.infer<typeof memorySchema>>;

const EMPTY: JobMemory = { saved: [] };
const CHANGED = "rolecue:jobs";
const keyOf = (userId: string) => `rolecue:jobs:${userId}`;
// Keeps the choice for the visit when the browser refuses storage.
const fallback = new Map<string, string>();

function read(userId: string) {
  const kept = fallback.get(userId);
  if (kept !== undefined) return kept;
  try {
    return window.localStorage.getItem(keyOf(userId));
  } catch {
    return null;
  }
}

export function parseJobMemory(raw: string | null | undefined): JobMemory {
  if (!raw) return EMPTY;
  try {
    return memorySchema.parse(JSON.parse(raw));
  } catch {
    return EMPTY;
  }
}

function change(userId: string, next: (memory: JobMemory) => JobMemory) {
  const before = parseJobMemory(read(userId));
  const after = next(before);
  if (after === before) return;
  const raw = JSON.stringify(after);
  try {
    window.localStorage.setItem(keyOf(userId), raw);
    fallback.delete(userId);
  } catch {
    // Blocked or full.
    fallback.set(userId, raw);
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  // Another tab of the same browser.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useJobMemory(userId: string) {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(userId) ?? "",
    () => "",
  );
  const memory = useMemo(() => parseJobMemory(raw), [raw]);
  const t = useTranslations("candidate.jobBoard");
  const toggleSaved = useCallback(
    (id: string) =>
      change(userId, (current) => {
        if (current.saved.includes(id))
          return {
            ...current,
            saved: current.saved.filter((item) => item !== id),
          };
        // A full list is said out loud; dropping the oldest job silently lost it.
        if (current.saved.length >= MAX_SAVED) {
          gooeyToast.error(t("savedFull", { max: MAX_SAVED }));
          return current;
        }
        return { ...current, saved: [id, ...current.saved] };
      }),
    [userId, t],
  );
  return { memory, toggleSaved };
}

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { z } from "zod";

// What this browser remembers about someone's job hunt: saved jobs and opened jobs. It stays on the
// device, because the API has no place for it; every reader copes with it being empty, blocked or edited by hand.
const MAX_SAVED = 50;
const MAX_VIEWED = 300;

const memorySchema = z.object({
  saved: z.array(z.uuid()).catch([]),
  viewed: z.array(z.uuid()).catch([]),
});
export type JobMemory = Readonly<z.infer<typeof memorySchema>>;

const EMPTY: JobMemory = { saved: [], viewed: [] };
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

const first = (value: string, list: readonly string[], max: number) =>
  [value, ...list.filter((item) => item !== value)].slice(0, max);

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
  const toggleSaved = useCallback(
    (id: string) =>
      change(userId, (current) => ({
        ...current,
        saved: current.saved.includes(id)
          ? current.saved.filter((item) => item !== id)
          : first(id, current.saved, MAX_SAVED),
      })),
    [userId],
  );
  const markViewed = useCallback(
    (id: string) =>
      change(userId, (current) =>
        current.viewed.includes(id)
          ? current
          : { ...current, viewed: first(id, current.viewed, MAX_VIEWED) },
      ),
    [userId],
  );
  return { memory, toggleSaved, markViewed };
}

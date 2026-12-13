import { useCallback, useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

// One navigation in this tab. No URL parameter, persisted flag or socket
// event can re-arm an entrance after a reload, resume or reconnect.
const starts = new WeakMap<QueryClient, { owner: string; id: string }>();
export function markRoomStart(
  client: QueryClient,
  owner: string,
  id: string,
  intro: boolean,
) {
  if (intro) starts.set(client, { owner, id });
  else starts.delete(client);
}

export function useRoomEntrance(
  owner: string,
  id: string,
  canStart: boolean,
  selected: boolean,
  waiting: boolean,
) {
  const client = useQueryClient();
  const [pending, setPending] = useState(() => {
    const start = starts.get(client);
    return start?.owner === owner && start.id === id;
  });
  const finish = useCallback(() => setPending(false), []);
  useEffect(() => {
    const start = starts.get(client);
    if (start?.owner === owner && start.id === id) starts.delete(client);
  }, [owner, id, client]);
  if (pending && canStart && !waiting && !selected) setPending(false);
  useEffect(() => {
    if (!pending || !canStart) return;
    // Includes asset loading. A suspended renderer must never strand a session.
    const timeout = window.setTimeout(finish, 26000);
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") finish();
    }
    window.addEventListener("keydown", escape);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("keydown", escape);
    };
  }, [pending, canStart, finish]);
  return { pending, finish };
}

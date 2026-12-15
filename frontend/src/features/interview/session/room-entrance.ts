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
  ready = false,
) {
  const client = useQueryClient();
  const [pending, setPending] = useState(() => {
    const start = starts.get(client);
    return start?.owner === owner && start.id === id;
  });
  const [seated, setSeated] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const onSeated = useCallback(() => setSeated(true), []);
  const finish = useCallback(() => setPending(false), []);
  const skip = useCallback(() => {
    if (!ready || seated) finish();
    else setSkipping(true);
  }, [finish, ready, seated]);
  useEffect(() => {
    if (!pending || !skipping) return;
    const timer = window.setTimeout(finish, 300);
    return () => clearTimeout(timer);
  }, [pending, skipping, finish]);
  useEffect(() => {
    const start = starts.get(client);
    if (start?.owner === owner && start.id === id) starts.delete(client);
  }, [owner, id, client]);
  if (pending && canStart && !selected) setPending(false);
  useEffect(() => {
    if (!pending || !canStart) return;
    // Restart the watchdog on the first rendered frame. Slow downloads
    // must not consume the time reserved for the entrance.
    const timeout = window.setTimeout(finish, ready ? 32_000 : 26_000);
    return () => clearTimeout(timeout);
  }, [pending, canStart, finish, ready]);
  useEffect(() => {
    if (!pending || !canStart) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") skip();
    }
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
    };
  }, [pending, canStart, skip]);
  return { pending, finish, skip, skipping, seated, onSeated };
}

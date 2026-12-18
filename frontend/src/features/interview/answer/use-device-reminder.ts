import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { DeviceReason } from "../transport/protocol";

export function useCameraLost(track?: MediaStreamTrack) {
  const subscribe = useCallback(
    (update: () => void) => {
      const events = ["mute", "unmute", "ended"];
      events.forEach((event) => track?.addEventListener(event, update));
      return () =>
        events.forEach((event) => track?.removeEventListener(event, update));
    },
    [track],
  );
  return useSyncExternalStore(
    subscribe,
    () => !!track && (track.muted || track.readyState === "ended"),
    () => false,
  );
}

export function useDeviceReminder(
  reason: DeviceReason | null,
  active: boolean,
  history: Set<string>,
  send: (reason: DeviceReason) => boolean,
) {
  useEffect(() => {
    if (!active || !reason || history.has(reason)) return;
    const timer = setTimeout(() => {
      if (send(reason)) history.add(reason);
    }, 3000);
    return () => clearTimeout(timer);
  }, [active, reason, history, send]);
}

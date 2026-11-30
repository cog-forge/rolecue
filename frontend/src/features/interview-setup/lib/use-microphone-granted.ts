"use client";

import { useEffect, useState } from "react";

type PermissionReading = PermissionState | "unknown";

/**
 * Whether the browser lets this site use the microphone. The interview room opens its own capture, so
 * the setup page only needs the permission: stopping or muting the check must not take it away.
 *
 * The Permissions API answers it when the browser supports a "microphone" query (Firefox does not).
 * Otherwise a stream seen once on this page counts as granted. A denial always wins.
 */
export function useMicrophoneGranted(live: boolean): boolean {
  const [reading, setReading] = useState<PermissionReading>("unknown");
  const [acquired, setAcquired] = useState(false);
  if (live && !acquired) setAcquired(true);

  useEffect(() => {
    let status: PermissionStatus | undefined;
    let cancelled = false;
    const update = () => {
      if (status && !cancelled) setReading(status.state);
    };
    try {
      void navigator.permissions
        ?.query({ name: "microphone" as PermissionName })
        .then((result) => {
          if (cancelled) return;
          status = result;
          result.addEventListener("change", update);
          update();
        })
        .catch(() => {});
    } catch {
      // No Permissions API: the acquired stream is the only signal.
    }
    return () => {
      cancelled = true;
      status?.removeEventListener("change", update);
    };
  }, []);

  return reading !== "denied" && (reading === "granted" || acquired);
}

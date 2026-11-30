"use client";

import { useEffect, useState } from "react";

/**
 * Whether the microphone was allowed during this visit and still is. The interview room opens its own
 * capture, so once the check has shown the microphone works, stopping or muting it must not take Start
 * away.
 *
 * It is true only after a stream was seen on this page: a permission granted in an earlier visit does
 * not skip the check. The Permissions API (not every browser has a "microphone" query) is only used to
 * withdraw it when the permission is denied or revoked afterwards.
 */
export function useMicrophoneGranted(live: boolean): boolean {
  const [denied, setDenied] = useState(false);
  const [acquired, setAcquired] = useState(false);
  if (live && !acquired) setAcquired(true);

  useEffect(() => {
    let status: PermissionStatus | undefined;
    let cancelled = false;
    const update = () => {
      if (status && !cancelled) setDenied(status.state === "denied");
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
      // No Permissions API: a stream seen once is the only signal.
    }
    return () => {
      cancelled = true;
      status?.removeEventListener("change", update);
    };
  }, []);

  return acquired && !denied;
}

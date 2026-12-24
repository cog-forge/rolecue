"use client";
import { useSyncExternalStore } from "react";
import { MonitorSmartphone, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { isWebGLAvailable } from "@/components/avatar-viewer/webgl";

// The interview room is built for desktop browsers (README "Desktop browsers only"): phones and
// tablets, or a window narrower than the room's layout, get a warning before the session starts.
const handheld = "(max-width: 1023px), (hover: none) and (pointer: coarse)";

function subscribeHandheld(onChange: () => void) {
  const query = window.matchMedia(handheld);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isHandheld = () => window.matchMedia(handheld).matches;
const noSubscription = () => () => {};

/** Warns before a session starts when this device cannot give the full interview room. Never blocks Start. */
export function DeviceNotice() {
  const t = useTranslations("candidate.setup.readiness.device");
  const small = useSyncExternalStore(
    subscribeHandheld,
    isHandheld,
    () => false,
  );
  const webgl = useSyncExternalStore(
    noSubscription,
    isWebGLAvailable,
    () => true,
  );
  if (!small && webgl) return null;
  const Icon = small ? MonitorSmartphone : TriangleAlert;
  return (
    <div
      role="status"
      data-testid="device-notice"
      className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-100"
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">
          {small ? t("handheldTitle") : t("noWebglTitle")}
        </p>
        <p className="text-amber-900/90 dark:text-amber-100/90">
          {small ? t("handheldBody") : t("noWebglBody")}
        </p>
        {small && !webgl && (
          <p className="text-amber-900/90 dark:text-amber-100/90">
            {t("noWebglBody")}
          </p>
        )}
      </div>
    </div>
  );
}

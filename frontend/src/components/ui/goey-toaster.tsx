"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import {
  GooeyToaster as GooeyToasterPrimitive,
  gooeyToast as show,
  type GooeyToastOptions,
} from "goey-toast";
import { useHydrated } from "@/lib/use-hydrated";

// What Cue says when the caller gives one line only. The toaster fills these in, in the reader's language.
const lines: Partial<Record<"done" | "failed" | "notice", string>> = {};

type Kind = "success" | "error" | "warning" | "info";

// Long enough to read two lines; the bar under them runs for the same time.
const timing = { displayDuration: 5_200 };
// The title is one line that cannot wrap. A longer one is a sentence and goes in the body.
const TITLE_MAX = 34;

function send(kind: Kind, title: string, options?: GooeyToastOptions) {
  const { done, failed, notice } = lines;
  // No toaster on the page yet, so there is nothing to add.
  if (!done || !failed || !notice)
    return options ? show[kind](title, options) : show[kind](title);
  if (options?.description) return show[kind](title, { timing, ...options });
  if (kind === "success" && title.length <= TITLE_MAX)
    return show.success(title, { timing, ...options, description: done });
  // An error, a notice or a long success is a sentence. It goes in the body, where it can wrap, under a short title.
  const short = { success: done, error: failed, warning: notice, info: notice };
  return show[kind](short[kind], {
    timing,
    ...options,
    description: title,
  });
}

/** Every toast has a short title and one line under it, so they all open to the same shape. */
export const gooeyToast = {
  success: (title: string, options?: GooeyToastOptions) =>
    send("success", title, options),
  error: (title: string, options?: GooeyToastOptions) =>
    send("error", title, options),
  warning: (title: string, options?: GooeyToastOptions) =>
    send("warning", title, options),
  info: (title: string, options?: GooeyToastOptions) =>
    send("info", title, options),
};

/** Cue, the colours and the timer bar are styled in globals.css ("Toasts"). */
export function GooeyToaster({ spring }: { spring: boolean }) {
  const t = useTranslations("common.toast");
  const done = t("done");
  const failed = t("failed");
  const notice = t("notice");
  const hydrated = useHydrated();
  useEffect(() => {
    Object.assign(lines, { done, failed, notice });
  }, [done, failed, notice]);
  if (!hydrated) return null;
  return (
    <GooeyToasterPrimitive
      position="bottom-right"
      preset="smooth"
      spring={spring}
      duration={5000}
      closeButton
      showProgress
      showTimestamp={false}
      visibleToasts={3}
    />
  );
}

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const iconMotion =
  "col-start-1 row-start-1 size-4 motion-safe:transition-[opacity,scale,rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-(--ease-smooth-out)";

// Copies a secret to the clipboard; the icon swaps to a check while it is confirmed.
export function CopyButton({
  value,
  label,
  children,
}: {
  value: string;
  label: string;
  children?: ReactNode;
}) {
  const t = useTranslations("auth.security.copy");
  const [feedback, setFeedback] = useState<{
    state: "copied" | "failed";
  } | null>(null);
  const request = useRef(0);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    const attempt = ++request.current;
    let state: "copied" | "failed";
    try {
      await navigator.clipboard.writeText(value);
      state = "copied";
    } catch {
      state = "failed";
    }
    if (attempt === request.current) setFeedback({ state });
  }

  const copied = feedback?.state === "copied";
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={children ? "default" : "icon"}
        className={children ? "min-h-11" : "size-11 shrink-0"}
        aria-label={children ? undefined : label}
        onClick={copy}
      >
        <span
          className="inline-grid size-4 shrink-0"
          data-slot="copy-icon"
          data-state={feedback?.state ?? "idle"}
          aria-hidden
        >
          <Copy
            className={cn(iconMotion, copied && "scale-75 rotate-12 opacity-0")}
          />
          <Check
            className={cn(
              iconMotion,
              !copied && "scale-75 -rotate-12 opacity-0",
            )}
          />
        </span>
        {children}
      </Button>
      <span role="status" className="sr-only">
        {copied ? t("copied") : feedback?.state === "failed" ? t("failed") : ""}
      </span>
    </>
  );
}

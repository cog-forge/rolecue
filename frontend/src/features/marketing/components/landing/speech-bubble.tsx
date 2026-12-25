import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** What someone says in front of an app picture. It comes up when its picture is in front. */
export function SpeechBubble({
  who,
  mine = false,
  shown,
  order = 0,
  className,
  children,
}: {
  who?: string;
  /** The visitor's own words: blue, with the tail on the other side. */
  mine?: boolean;
  shown: boolean;
  /** Its turn among the bubbles of one picture. */
  order?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{ transitionDelay: shown ? `${order * 350}ms` : undefined }}
      className={cn(
        "absolute max-w-[min(380px,82%)] rounded-[22px] px-4.5 py-3.5 text-[17px] leading-[1.45] font-medium shadow-[0_18px_44px_rgb(3_14_38/34%)] transition-[opacity,translate] duration-(--duration-slow) ease-(--ease-smooth-out) motion-reduce:transition-none max-[860px]:px-3.5 max-[860px]:py-2.5 max-[860px]:text-[15px]",
        mine
          ? "rounded-br-md bg-(--rolecue-brand-blue) text-white"
          : "rounded-bl-md bg-white text-(--rolecue-ink)",
        shown ? "opacity-100" : "translate-y-4.5 opacity-0",
        className,
      )}
    >
      {who && (
        <span
          className={cn(
            "mb-0.5 block text-sm font-semibold",
            mine ? "text-[#cfe3ff]" : "text-(--rolecue-ink-muted)",
          )}
        >
          {who}
        </span>
      )}
      {children}
    </div>
  );
}

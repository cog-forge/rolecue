import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

// Magic UI Bento Grid: https://magicui.design/docs/components/bento-grid
// Content controls row height; cards stack before the workspace has room for columns.
export function BentoGrid({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn(
        "grid w-full grid-cols-1 auto-rows-auto gap-4 md:grid-cols-6 xl:grid-cols-12",
        "[&>*]:motion-safe:animate-in [&>*]:motion-safe:fade-in-0 [&>*]:motion-safe:slide-in-from-bottom-2 [&>*]:motion-safe:duration-(--duration-fast) [&>*]:motion-safe:fill-mode-both",
        "[&>*:nth-child(2)]:motion-safe:delay-50 [&>*:nth-child(3)]:motion-safe:delay-100 [&>*:nth-child(4)]:motion-safe:delay-150 [&>*:nth-child(5)]:motion-safe:delay-150 [&>*:nth-child(6)]:motion-safe:delay-200 [&>*:nth-child(7)]:motion-safe:delay-200",
        className,
      )}
      {...props}
    />
  );
}

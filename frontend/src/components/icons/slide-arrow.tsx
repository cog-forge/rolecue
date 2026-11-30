import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function SlideArrow({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative size-4 shrink-0 overflow-hidden", className)}
    >
      <span className="absolute inset-y-0 right-0 grid w-[200%] grid-cols-2 place-items-center motion-safe:transition-[translate] motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:group-hover/button:translate-x-1/2 motion-safe:group-focus-visible/button:translate-x-1/2">
        <ArrowRight className="size-4" />
        <ArrowRight className="size-4" />
      </span>
    </span>
  );
}

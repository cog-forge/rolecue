import { cn } from "@/lib/utils";
import { Wave } from "./wave";

/** The water in front: it covers the lower half of whoever swims behind it. */
export function NearSea({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0",
        className,
      )}
    >
      <Wave shape="chop" className="text-(--landing-sea-near)" />
    </div>
  );
}

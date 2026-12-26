import { cn } from "@/lib/utils";

/** Rings that spread on the water under the island. */
export function Ripples({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute aspect-4/1 -translate-x-1/2 -translate-y-1/2 motion-reduce:hidden",
        className,
      )}
    >
      {["0s", "1.7s", "3.4s"].map((delay) => (
        <span
          key={delay}
          style={{ animationDelay: delay }}
          className="absolute inset-0 animate-sea-ripple rounded-[50%] border-3 border-white/70 opacity-0"
        />
      ))}
    </div>
  );
}

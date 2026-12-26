import type { Ref } from "react";
import { Cue, type CueMood } from "@/components/cue/cue";
import { cn } from "@/lib/utils";

// Reading the posting, listening, surprised by the follow-up, thinking it over, glad of the better score.
const moods: readonly CueMood[] = ["note", "listen", "wow", "think", "cheer"];

/** Cue swims along and reacts to what happens at each stop. */
export function DiveCue({
  stop,
  ref,
}: {
  stop: number;
  ref: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 z-60 grid w-[clamp(110px,12.5vw,190px)] will-change-transform max-[860px]:w-24"
    >
      {moods.map((mood, index) => (
        <Cue
          key={mood}
          mood={mood}
          className={cn(
            "w-full transition-opacity duration-(--duration-fast) [grid-area:1/1] motion-reduce:transition-none",
            index === stop ? "opacity-100" : "opacity-0",
          )}
        />
      ))}
    </div>
  );
}

"use client";

import { CountUp } from "@/components/motion/count-up";

/** A score out of 100 that counts up when its picture comes to the front. */
export function BubbleScore({
  value,
  shown,
}: {
  value: number;
  shown: boolean;
}) {
  return (
    <span className="mr-1.5 whitespace-nowrap">
      <span className="text-[60px] leading-none font-[850] tracking-[-0.04em] tabular-nums max-[860px]:text-[44px]">
        <CountUp
          value={shown ? value : 0}
          format={(score) => String(Math.round(score))}
        />
      </span>{" "}
      <span className="text-[17px] text-(--rolecue-ink-muted)">/ 100</span>
    </span>
  );
}

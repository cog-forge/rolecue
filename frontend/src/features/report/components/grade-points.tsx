"use client";

import { cn } from "@/lib/utils";
import { gradeBand } from "../utils/grade-bands";
import { useGradeColours } from "./grade-bands-context";

// Points tinted with the colour of their range. The text keeps the normal ink, so any chosen colour stays
// readable, and the range's name (when it has one) says the same thing in words.
export function GradePoints({
  earned,
  max,
  children,
  className,
}: {
  earned: number;
  max: number;
  children: React.ReactNode;
  className?: string;
}) {
  const { bands } = useGradeColours();
  const band = gradeBand(earned, max, bands);
  if (!band) return <span className="tabular-nums">{children}</span>;
  return (
    <span
      data-testid="grade-points"
      data-grade-color={band.color}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold tabular-nums",
        className,
      )}
      style={{
        borderColor: band.color,
        backgroundColor: `color-mix(in oklab, ${band.color} 16%, transparent)`,
      }}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: band.color }}
      />
      {children}
      {band.label && <span className="font-medium">· {band.label}</span>}
    </span>
  );
}

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const tones = {
  topic: "bg-[#d5e8fe] text-[#174a9c]",
  gap: "bg-[#ffe7ae] text-[#664300]",
  better: "bg-[#c9f0dc] text-[#0f5637]",
} as const;

/** The words of a line that matter: what they will ask, what was missing, what got better. */
export function Marked({
  tone,
  children,
}: {
  tone: keyof typeof tones;
  children: ReactNode;
}) {
  return (
    <mark
      className={cn(
        "rounded-md box-decoration-clone px-1.5 py-px font-bold",
        tones[tone],
      )}
    >
      {children}
    </mark>
  );
}

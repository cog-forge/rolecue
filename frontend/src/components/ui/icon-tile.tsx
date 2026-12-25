import type { ComponentType } from "react";
import { cn } from "@/lib/utils";

// The pastel square behind a section or metric icon. The tone names a subject (see lib/tone.ts), never a
// status, and the icon always sits next to its label so colour is not the only cue.
const tones = {
  brand: "bg-brand-secondary text-brand-secondary-foreground",
  sky: "bg-tone-sky-soft text-tone-sky",
  mint: "bg-tone-mint-soft text-tone-mint",
  peach: "bg-tone-peach-soft text-tone-peach",
  lilac: "bg-tone-lilac-soft text-tone-lilac",
  sun: "bg-tone-sun-soft text-tone-sun",
  rose: "bg-tone-rose-soft text-tone-rose",
  teal: "bg-tone-teal-soft text-tone-teal",
  // On the hero card the ground is already pastel, so the tile turns white.
  hero: "bg-card text-brand-primary-ink",
} as const;

export type IconTileTone = keyof typeof tones;

const sizes = {
  sm: "size-8 rounded-md [&>svg]:size-4",
  md: "size-10 rounded-lg [&>svg]:size-5",
  lg: "size-12 rounded-xl [&>svg]:size-6",
  xl: "size-14 rounded-2xl [&>svg]:size-7",
} as const;

export function IconTile({
  icon: Icon,
  tone = "brand",
  size = "md",
  className,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone?: IconTileTone;
  size?: keyof typeof sizes;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-slot="icon-tile"
      className={cn(
        "grid shrink-0 place-items-center",
        sizes[size],
        tones[tone],
        className,
      )}
    >
      <Icon aria-hidden />
    </span>
  );
}

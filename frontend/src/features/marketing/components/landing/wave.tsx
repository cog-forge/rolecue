import { cn } from "@/lib/utils";

const WIDTH = 2400;
const HEIGHT = 46;

// `length` is half a wave. The drawing repeats twice, so it can slide by half its width without a seam.
function crest(length: number, lift: number) {
  const next = `t${length} 0`.repeat(WIDTH / length - 1);
  return `M0 24q${length / 2} ${-lift} ${length} 0${next}`;
}

const shapes = {
  swell: `${crest(300, 34)}V${HEIGHT}H0z`,
  wave: `${crest(200, 28)}V${HEIGHT}H0z`,
  chop: `${crest(150, 26)}V${HEIGHT}H0z`,
  // Hangs from the top edge: the underside of the sea above a white section.
  hanging: `${crest(200, -28)}V0H0z`,
} as const;

/** A strip of waves that drifts sideways. The colour comes from the text colour. */
export function Wave({
  shape = "wave",
  className,
}: {
  shape?: keyof typeof shapes;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      fill="currentColor"
      className={cn(
        "pointer-events-none absolute left-0 h-11.5 w-[200%] motion-safe:animate-sea-drift",
        shape === "hanging" ? "top-0" : "bottom-[calc(100%-1px)]",
        className,
      )}
    >
      <path d={shapes[shape]} />
    </svg>
  );
}

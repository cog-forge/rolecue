import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { landingFocus } from "../rolecue-landing-styles";

const marks = [
  { id: "role", metres: 5 },
  { id: "answer", metres: 20 },
  { id: "followUp", metres: 30 },
  { id: "report", metres: 15 },
  { id: "again", metres: 3 },
] as const;

/** How deep the page is. Each mark goes to its stop. */
export function DepthGauge({
  stop,
  onPick,
}: {
  stop: number;
  onPick: (stop: number) => void;
}) {
  const t = useTranslations("public.landing.dive");
  return (
    <nav
      aria-label={t("gauge")}
      className="absolute top-1/2 right-6.5 z-60 h-[46vh] w-15.5 -translate-y-1/2 text-sm font-semibold text-white before:absolute before:inset-y-0 before:right-2 before:w-0.5 before:bg-white/35 max-[860px]:top-[62%] max-[860px]:right-2 max-[860px]:h-[36vh] max-[860px]:w-6"
    >
      {marks.map(({ id, metres }, index) => (
        <button
          key={id}
          type="button"
          aria-label={t(`stops.${id}.title`)}
          aria-current={index === stop ? "step" : undefined}
          onClick={() => onPick(index)}
          style={{ top: `${index * 25}%` }}
          className={cn(
            landingFocus,
            "absolute right-0 h-11 w-full -translate-y-1/2 cursor-pointer rounded-lg text-left tabular-nums transition-opacity after:absolute after:top-1/2 after:-translate-y-1/2 after:rounded-full hover:opacity-100 focus-visible:outline-white",
            index === stop
              ? "opacity-100 after:-right-px after:size-5 after:bg-(--landing-sun)"
              : "opacity-75 after:right-1 after:size-2.5 after:bg-white",
          )}
        >
          <span className="max-[860px]:hidden">{metres} m</span>
        </button>
      ))}
    </nav>
  );
}

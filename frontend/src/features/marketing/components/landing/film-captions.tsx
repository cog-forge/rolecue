import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const lines = ["corridor", "opens", "walks", "hello", "begin"] as const;

/** What happens in the scene, one line at a time. */
export function FilmCaptions({ current }: { current: number }) {
  const t = useTranslations("public.landing.door.captions");
  return lines.map((line, index) => (
    <p
      key={line}
      className={cn(
        "absolute bottom-[9%] left-[max(24px,calc((100vw-1240px)/2))] z-10 m-0 max-w-[13ch] text-[clamp(34px,5.4vw,84px)] leading-[1.04] font-extrabold tracking-[-0.04em] text-white transition-[opacity,translate] duration-(--duration-slow) ease-(--ease-smooth-out) motion-reduce:transition-none max-[860px]:bottom-[19%]",
        index === current ? "opacity-100" : "translate-y-6 opacity-0",
      )}
    >
      {t(line)}
    </p>
  ));
}

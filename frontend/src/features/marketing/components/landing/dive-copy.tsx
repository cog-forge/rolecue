import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const stops = ["role", "answer", "followUp", "report", "again"] as const;

/** The words of the five stops, in one place on the screen. All of them stay in the page for screen readers. */
export function DiveCopy({ stop }: { stop: number }) {
  const t = useTranslations("public.landing.dive.stops");
  return (
    <ol className="absolute top-[42%] left-[max(20px,calc((100vw-1240px)/2))] z-50 m-0 w-[min(370px,29vw)] list-none p-0 text-white max-[860px]:top-[16%] max-[860px]:right-11 max-[860px]:w-auto">
      {stops.map((id, index) => (
        <li
          key={id}
          className={cn(
            "pointer-events-none absolute top-0 -translate-y-1/2 transition-[opacity,transform] duration-(--duration-slow) ease-(--ease-smooth-out) motion-reduce:transition-none max-[860px]:right-0 max-[860px]:translate-y-0",
            index === stop
              ? "opacity-100"
              : "transform-[translateY(30px)] opacity-0",
          )}
        >
          <h3 className="m-0 text-[clamp(34px,3.9vw,58px)] leading-[1.04] font-extrabold tracking-[-0.035em] text-balance max-[860px]:text-[32px]">
            {t(`${id}.title`)}
          </h3>
          <p className="m-0 mt-4 text-[19px] leading-normal text-[#e4f0ff] max-[860px]:mt-2 max-[860px]:text-[17px]">
            {t(`${id}.text`)}
          </p>
        </li>
      ))}
    </ol>
  );
}

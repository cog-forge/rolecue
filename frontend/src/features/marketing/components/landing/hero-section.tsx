import { useTranslations } from "next-intl";
import { Cue } from "@/components/cue/cue";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { HeroLottieSequence } from "../hero-lottie-sequence";
import { LandingCtaLink } from "../landing-cta-link";
import { hugeText } from "../rolecue-landing-styles";
import { HeroNote } from "./hero-note";
import { NearSea } from "./near-sea";
import { Ripples } from "./ripples";
import { Wave } from "./wave";

const headline = cn(
  "absolute z-20 text-[clamp(3.6rem,9vw,10.4rem)] [&:lang(vi)]:text-[clamp(3.6rem,7.7vw,8.2rem)] max-[860px]:inset-x-0 max-[860px]:text-center max-[860px]:text-[clamp(3rem,14vw,5rem)]! max-[430px]:[&:lang(vi)]:text-[2.8rem]!",
  hugeText,
);

// The same words again, very large and nearly the colour of the sky and the sea behind them.
const ghost = cn(
  "absolute text-[clamp(9rem,17vw,19rem)] whitespace-nowrap max-[860px]:hidden",
  hugeText,
);

export function HeroSection() {
  const t = useTranslations("public.landing.hero");
  return (
    <section
      aria-label={t("ariaLabel")}
      className="relative isolate h-[max(100svh,680px)] overflow-hidden bg-[linear-gradient(var(--landing-sky-high),var(--rolecue-hero-surface)_55%)] max-[860px]:h-[max(100svh,600px)]"
      id="top"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 overflow-hidden select-none"
      >
        <span
          className={cn(ghost, "top-[12%] left-[1%] text-[rgb(28_72_150/7%)]")}
        >
          {t("headlineLeft")}
        </span>
        <div className="absolute inset-x-0 top-[57%] bottom-0 bg-[linear-gradient(var(--landing-sea-crest),var(--landing-sea-light)_45%,var(--landing-sea))]">
          <Wave
            shape="swell"
            className="bottom-[calc(100%-12px)] text-(--landing-sea-crest) opacity-50 [animation-direction:reverse] [animation-duration:22s]"
          />
          <Wave className="text-(--landing-sea-crest)" />
        </div>
        <span className={cn(ghost, "top-1/2 right-[-3%] text-white/24")}>
          {t("headlineRight")}
        </span>
        <Cue
          mood="hello"
          className="absolute top-[47%] left-[15%] w-[clamp(120px,12.5vw,190px)] motion-safe:animate-sea-float max-[860px]:hidden"
        />
        <NearSea className="top-[65%] bg-[linear-gradient(var(--landing-sea-near),#7db8f5_34%,var(--landing-sea))]" />
        <Ripples className="top-[66%] left-[46.5%] w-[clamp(300px,40vw,620px)]" />
      </div>

      <h1 className="sr-only">{t("headline")}</h1>
      <span
        aria-hidden="true"
        className={cn(
          headline,
          "top-[23%] left-[clamp(24px,5vw,84px)] text-(--rolecue-ink) max-[860px]:top-[12%]",
        )}
      >
        {t("headlineLeft")}
      </span>
      <div className="pointer-events-none absolute top-[43%] left-[46.5%] z-30 -translate-x-1/2 -translate-y-1/2 max-[860px]:top-[39%] max-[860px]:left-1/2">
        <HeroLottieSequence className="w-[clamp(360px,42vw,640px)] motion-safe:animate-sea-float max-[860px]:w-[108vw]" />
      </div>
      <span
        aria-hidden="true"
        className={cn(
          headline,
          "top-[52%] right-[clamp(24px,4.4vw,72px)] text-(--landing-headline) max-[860px]:top-[59.5%] max-[860px]:z-40",
        )}
      >
        {t("headlineRight")}
      </span>

      <div className="absolute top-[36%] right-[clamp(24px,5vw,84px)] z-40 w-56.5 border-b border-white pb-3 text-right max-[1100px]:hidden">
        <HeroNote title={t("feedbackTitle")} text={t("feedbackText")} />
        <svg
          aria-hidden="true"
          viewBox="0 0 112 48"
          fill="none"
          className="absolute top-1/2 right-full h-12 w-27.5 text-white"
        >
          <path d="M112 24H40L11 40" stroke="currentColor" />
          <circle cx="7" cy="42" r="4" fill="currentColor" />
        </svg>
      </div>

      <div className="absolute bottom-11 left-[clamp(24px,5vw,84px)] z-40 w-[min(270px,26vw)] border-t border-white/80 pt-3.5 max-[860px]:hidden">
        <HeroNote title={t("practiceTitle")} text={t("practiceText")} />
      </div>
      <div className="absolute right-[clamp(24px,5vw,84px)] bottom-11 z-40 w-[min(270px,26vw)] border-t border-white/80 pt-3.5 max-[860px]:hidden">
        <HeroNote title={t("roleTitle")} text={t("roleText")} />
      </div>

      <div className="absolute inset-x-5 bottom-11 z-50 mx-auto w-fit text-center max-[860px]:bottom-8.5">
        <p className="mt-0 mb-3.5 font-semibold text-balance text-(--rolecue-ink)">
          {t("tagline")}
        </p>
        <LandingCtaLink href={routes.interviews.new.jobDescription}>
          {t("start")}
        </LandingCtaLink>
      </div>
    </section>
  );
}

import { useTranslations } from "next-intl";
import { Cue } from "@/components/cue/cue";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { HeroLottieSequence } from "./hero-lottie-sequence";
import { NearSea } from "./landing/near-sea";
import { Ripples } from "./landing/ripples";
import { Wave } from "./landing/wave";
import { LandingCtaLink } from "./landing-cta-link";
import { hugeText } from "./rolecue-landing-styles";

/** The sea of the first screen again, now with the job: the island shows the candidate who was hired. */
export function ClosingCtaSection() {
  const t = useTranslations("public.landing.closing");
  return (
    <section
      id="start"
      aria-labelledby="closing-cta-title"
      className="relative isolate h-[max(92svh,680px)] overflow-hidden bg-[linear-gradient(var(--rolecue-canvas),var(--rolecue-hero-surface)_40%)]"
    >
      <h2
        id="closing-cta-title"
        className={cn(
          "absolute inset-x-5 top-[13%] z-10 m-0 text-center text-[clamp(34px,6.6vw,104px)] text-(--rolecue-ink)",
          hugeText,
        )}
      >
        {t("title")}
      </h2>
      <div aria-hidden="true" className="absolute inset-0">
        <div className="absolute inset-x-0 top-[54%] bottom-0 bg-[linear-gradient(var(--landing-sea-crest),#5b9fe9_60%,var(--landing-footer))]">
          <Wave className="text-(--landing-sea-crest)" />
        </div>
        <Ripples className="top-[71%] left-1/2 w-[clamp(300px,40vw,620px)]" />
        <Cue
          mood="cheer"
          className="absolute top-[42%] right-[14%] w-[clamp(130px,14vw,220px)] motion-safe:animate-sea-float max-[860px]:top-[40%] max-[860px]:right-[3%] max-[860px]:w-26"
        />
        <NearSea className="top-[68%] bg-[linear-gradient(var(--landing-sea-near),#5b9fe9_40%,var(--landing-footer))]" />
        <div className="absolute top-[52%] left-1/2 -translate-1/2">
          <HeroLottieSequence
            only="hired"
            className="w-[clamp(340px,42vw,640px)] motion-safe:animate-sea-float"
          />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-[15%] z-20 grid place-items-center">
        <LandingCtaLink href={routes.register}>{t("cta")}</LandingCtaLink>
      </div>
    </section>
  );
}

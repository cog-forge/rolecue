import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import { recruiterQuestion } from "../../lib/interview-lines";
import { LandingCtaLink } from "../landing-cta-link";
import { landingContainer, landingTitle } from "../rolecue-landing-styles";
import { CandidateVoices } from "./candidate-voices";

export function RecruitersSection() {
  const t = useTranslations("public.landing.recruiters");
  return (
    <section
      id="recruiters"
      aria-labelledby="landing-recruiters-title"
      className="scroll-mt-10 bg-white py-[clamp(80px,10vw,150px)]"
    >
      <div className={landingContainer}>
        <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start gap-x-18 gap-y-6 max-[860px]:grid-cols-1">
          <h2 id="landing-recruiters-title" className={landingTitle}>
            {t("title")}
          </h2>
          <div>
            <p className="m-0 text-[19px] text-(--rolecue-ink-muted)">
              {t("text")}
            </p>
            <p
              lang="en"
              className="mt-5.5 mb-0 w-fit rounded-3xl rounded-bl-md bg-(--rolecue-ink) px-5.5 py-3.5 text-xl font-semibold text-white"
            >
              {recruiterQuestion}
            </p>
          </div>
        </div>
        <div className="my-[clamp(30px,4vw,60px)]">
          <CandidateVoices />
          <p className="mt-4 mb-0 text-[15px] text-(--rolecue-ink-muted)">
            {t("example")}
          </p>
        </div>
        <LandingCtaLink href={routes.register}>{t("cta")}</LandingCtaLink>
      </div>
    </section>
  );
}

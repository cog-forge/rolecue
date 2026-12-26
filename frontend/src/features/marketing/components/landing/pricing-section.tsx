import { useTranslations } from "next-intl";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { LandingCtaLink } from "../landing-cta-link";
import { landingContainer, landingTitle } from "../rolecue-landing-styles";
import { SessionTicket } from "./session-ticket";
import { TicketTitle } from "./ticket-title";

export function PricingSection() {
  const t = useTranslations("public.landing.ticket");
  return (
    <section
      id="pricing"
      aria-labelledby="landing-pricing-title"
      className="overflow-hidden bg-(--rolecue-hero-surface) py-[clamp(80px,9vw,140px)]"
    >
      <div
        className={cn(
          landingContainer,
          "grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-center gap-x-16 gap-y-12 max-[860px]:grid-cols-1",
        )}
      >
        <div>
          <h2 id="landing-pricing-title" className={landingTitle}>
            <TicketTitle />
          </h2>
          <p className="mt-4 mb-7 max-w-[36ch] text-[19px] text-[#2f466e]">
            {t("text")}
          </p>
          <LandingCtaLink href={routes.register}>{t("cta")}</LandingCtaLink>
        </div>
        <SessionTicket />
      </div>
    </section>
  );
}

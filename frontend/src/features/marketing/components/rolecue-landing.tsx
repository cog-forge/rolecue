import { ClosingCtaSection } from "./closing-cta-section";
import { FaqSection } from "./faq-section";
import { DiveSection } from "./landing/dive-section";
import { DoorSection } from "./landing/door-section";
import { HeroSection } from "./landing/hero-section";
import { LandingFooter } from "./landing/landing-footer";
import { PricingSection } from "./landing/pricing-section";
import { RecruitersSection } from "./landing/recruiters-section";
import { RoomsSection } from "./landing/rooms-section";
import { MarketingHeader } from "./marketing-header";

/** The landing: a sea to dive into with Cue, then the door of the interview room. `data-landing` brings its colours. */
export function RoleCueLanding() {
  return (
    <div
      data-rolecue-theme="light"
      data-landing
      className="relative isolate min-w-0 overflow-x-clip bg-(--rolecue-canvas) text-[17px] leading-relaxed text-(--rolecue-ink)"
    >
      <MarketingHeader />
      <main id="main-content">
        <HeroSection />
        <DiveSection />
        <DoorSection />
        <RoomsSection />
        <RecruitersSection />
        <PricingSection />
        <FaqSection />
        <ClosingCtaSection />
      </main>
      <LandingFooter />
    </div>
  );
}

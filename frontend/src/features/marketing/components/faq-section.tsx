import { Heart, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";
import { FaqAnswer } from "./faq-answer";
import { MarketingBackdrop } from "./marketing-backdrop";
import { Reveal } from "./reveal";
import {
  eyebrow,
  landingContainer,
  landingFocus,
  sectionTitle,
} from "./rolecue-landing-styles";

const questions = [
  { id: "audience", sticker: "heart" as const },
  { id: "gettingStarted" },
  { id: "jobDescription" },
  { id: "interviewer" },
  { id: "afterSession" },
  { id: "free", sticker: "star" as const },
] as const;

export function FaqSection() {
  const t = useTranslations("public.landing.faq");
  return (
    <section
      aria-labelledby="faq-title"
      className="relative isolate border-t border-(--rolecue-border-soft) pt-[clamp(5rem,8vw,8rem)] pb-12 max-[760px]:pb-8"
    >
      <MarketingBackdrop layout="practice" />
      <div
        className={cn(landingContainer, "relative scroll-mt-28")}
        id="questions"
      >
        <div className="mx-auto max-w-[56rem]">
          <Reveal className="mb-10 sm:mb-12">
            <p className={eyebrow}>{t("eyebrow")}</p>
            <h2 className={cn(sectionTitle, "max-w-[20ch]")} id="faq-title">
              {t("title")}
            </h2>
          </Reveal>

          <Reveal delay={0.1}>
            <Accordion
              type="multiple"
              defaultValue={["question-1"]}
              className="gap-4 sm:gap-5"
              aria-label={t("ariaLabel")}
            >
              {questions.map((item, index) => (
                <AccordionItem
                  className="group/faq border-0! [&>[data-slot=accordion-content][data-state=open]]:animate-accordion-down [&>[data-slot=accordion-content][data-state=closed]]:animate-accordion-up [&>[data-slot=accordion-content]]:[--tw-animation-duration:var(--duration-slow)] [&>[data-slot=accordion-content]]:[--tw-ease:var(--ease-smooth-out)] motion-reduce:[&>[data-slot=accordion-content]]:animate-none!"
                  key={item.id}
                  value={`question-${index + 1}`}
                >
                  <AccordionTrigger
                    className={cn(
                      "group w-fit max-w-full flex-none cursor-pointer items-center gap-3 rounded-2xl border-0 p-0 text-left no-underline hover:no-underline sm:gap-5",
                      landingFocus,
                    )}
                    showIndicator={false}
                  >
                    <span className="relative block min-w-0 rounded-[1.25rem] bg-[color-mix(in_srgb,var(--rolecue-hero-surface)_55%,var(--rolecue-surface))] px-5 py-4 text-[clamp(1.05rem,1.65vw,1.45rem)] leading-snug font-medium tracking-[-0.02em] text-(--rolecue-ink) transition-colors duration-(--duration-fast) group-hover:bg-[color-mix(in_srgb,var(--rolecue-hero-surface)_80%,var(--rolecue-surface))] group-data-[state=open]:bg-(--rolecue-hero-surface) sm:rounded-[1.5rem] sm:px-7 sm:py-5 motion-reduce:transition-none!">
                      {t(`items.${item.id}.question`)}
                      {"sticker" in item && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "pointer-events-none absolute -top-3 inline-flex size-7 items-center justify-center rounded-full border border-(--rolecue-border-soft) bg-(--rolecue-surface) text-(--rolecue-brand-blue) shadow-xs sm:size-8",
                            index === 0
                              ? "right-2 rotate-12"
                              : "-left-1 -rotate-12",
                          )}
                        >
                          {item.sticker === "heart" ? (
                            <Heart className="size-3.5 fill-current sm:size-4" />
                          ) : (
                            <Star className="size-3.5 fill-current sm:size-4" />
                          )}
                        </span>
                      )}
                    </span>
                    <span
                      aria-hidden="true"
                      className="relative grid size-8 shrink-0 place-items-center text-(--rolecue-ink-muted) group-data-[state=open]:text-(--rolecue-ink) sm:size-10"
                    >
                      <span className="absolute h-0.5 w-4 rounded-full bg-current sm:w-5" />
                      <span className="absolute h-0.5 w-4 rotate-90 rounded-full bg-current transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) group-data-[state=open]:rotate-0 sm:w-5 motion-reduce:transition-none!" />
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="pt-2 pb-0 pl-5 sm:pt-3 sm:pl-[clamp(3rem,8vw,7rem)]">
                    <p className="ml-auto max-w-[46rem] rounded-[1.4rem] bg-(--rolecue-ink) px-5 py-5 text-[clamp(1rem,1.55vw,1.3rem)] leading-relaxed font-normal tracking-[-0.01em] text-(--rolecue-on-dark) sm:rounded-[1.75rem] sm:px-7 sm:py-6">
                      <FaqAnswer id={item.id} />
                    </p>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

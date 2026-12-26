import { useTranslations } from "next-intl";
import { Cue } from "@/components/cue/cue";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";
import { FaqAnswer } from "./faq-answer";
import {
  landingContainer,
  landingFocus,
  landingTitle,
} from "./rolecue-landing-styles";

const questions = ["needs", "role", "language", "privacy", "free"] as const;

/** The questions as a chat: you ask on the left, Cue answers on the right. */
export function FaqSection() {
  const t = useTranslations("public.landing.faq");
  return (
    <section
      id="questions"
      aria-labelledby="faq-title"
      className="scroll-mt-10 bg-[linear-gradient(color-mix(in_srgb,var(--rolecue-ink)_6%,transparent)_1px,transparent_1px),linear-gradient(90deg,color-mix(in_srgb,var(--rolecue-ink)_6%,transparent)_1px,transparent_1px)] bg-size-[56px_56px] py-[clamp(70px,8vw,120px)]"
    >
      <div className={landingContainer}>
        <h2 id="faq-title" className={cn(landingTitle, "text-center")}>
          {t("title")}
        </h2>
        <Accordion
          type="multiple"
          defaultValue={[questions[0]]}
          aria-label={t("ariaLabel")}
          className="mx-auto mt-10 max-w-215 gap-3.5"
        >
          {questions.map((id, index) => (
            <AccordionItem key={id} value={id} className="border-0!">
              <AccordionTrigger
                showIndicator={false}
                className={cn(
                  landingFocus,
                  "w-fit max-w-full flex-none rounded-3xl rounded-bl-md border-0 bg-(--landing-ask) px-5.5 py-3.5 text-[19px] leading-snug font-semibold text-(--rolecue-ink) hover:bg-(--landing-ask-hover) hover:no-underline",
                )}
              >
                {t(`items.${id}.question`)}
              </AccordionTrigger>
              <AccordionContent className="flex items-end justify-end gap-3 pt-3 pb-1">
                <p className="m-0 max-w-140 rounded-3xl rounded-br-md bg-(--rolecue-ink) px-5.5 py-4 text-[17px] leading-relaxed text-white">
                  <FaqAnswer id={id} />
                </p>
                <Cue
                  mood={index % 2 ? "happy" : "hello"}
                  className="w-18.5 shrink-0"
                />
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

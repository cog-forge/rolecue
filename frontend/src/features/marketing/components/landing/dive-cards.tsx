import { useLocale, useTranslations } from "next-intl";
import { interviewLines as lines } from "../../lib/interview-lines";
import { BubbleScore } from "./bubble-score";
import { DiveCard } from "./dive-card";
import { Marked } from "./marked";
import { SpeechBubble } from "./speech-bubble";
import { VoiceBars } from "./voice-bars";

/** What an English line means, for readers of another language. The English catalog leaves it empty. */
function Meaning({ children }: { children: string }) {
  if (!children) return null;
  return (
    <span className="mt-1.5 block text-[15px] font-normal text-(--rolecue-ink-muted) max-[860px]:hidden">
      {children}
    </span>
  );
}

/** One practice session in five pictures: the role, the question, the follow-up, the report, the next try. */
export function DiveCards({ stop }: { stop: number }) {
  const t = useTranslations("public.landing.dive");
  const locale = useLocale();
  return (
    <>
      <DiveCard src={`/landing/${locale}/role.webp`} alt={t("stops.role.alt")}>
        <SpeechBubble
          shown={stop === 0}
          who={t("fromJobDescription")}
          className="bottom-[-6%] left-[-7%]"
        >
          <span lang="en">
            {lines.jobDescription.before}
            <Marked tone="topic">{lines.jobDescription.marked}</Marked>
            {lines.jobDescription.after}
          </span>
          <span className="mt-2.5 flex flex-wrap gap-2">
            {lines.skills.map((skill) => (
              <span
                key={skill}
                className="rounded-full bg-[#e5f1ff] px-3 py-1 text-[15px] font-bold text-[#174a9c]"
              >
                {skill}
              </span>
            ))}
          </span>
        </SpeechBubble>
      </DiveCard>

      <DiveCard
        src={`/landing/${locale}/room.webp`}
        alt={t("stops.answer.alt")}
      >
        <SpeechBubble
          shown={stop === 1}
          who={t("interviewer")}
          className="bottom-[15%] left-[-9%] max-[860px]:top-[-24%] max-[860px]:bottom-auto max-[860px]:left-[-4%]"
        >
          <span lang="en">{lines.question}</span>
          <Meaning>{t("meaning.question")}</Meaning>
        </SpeechBubble>
        <SpeechBubble
          mine
          shown={stop === 1}
          order={1}
          who={t("you")}
          className="right-[-4%] bottom-[-5%] max-[860px]:bottom-[-22%]"
        >
          <span lang="en">{lines.answer}</span>
          <VoiceBars />
        </SpeechBubble>
      </DiveCard>

      <DiveCard src="/landing/interviewer.webp" alt={t("stops.followUp.alt")}>
        <SpeechBubble
          shown={stop === 2}
          who={t("followUp")}
          className="bottom-[12%] left-[-8%] max-[860px]:bottom-[-26%]"
        >
          <span lang="en">
            {lines.followUp.before}
            <Marked tone="gap">{lines.followUp.marked}</Marked>
            {lines.followUp.after}
          </span>
          <Meaning>{t("meaning.followUp")}</Meaning>
        </SpeechBubble>
      </DiveCard>

      <DiveCard
        src={`/landing/${locale}/report.webp`}
        alt={t("stops.report.alt")}
      >
        <SpeechBubble shown={stop === 3} className="top-[-8%] right-[-3%]">
          <BubbleScore value={lines.firstScore} shown={stop === 3} />
        </SpeechBubble>
        <SpeechBubble
          shown={stop === 3}
          order={1}
          className="bottom-[4%] left-[-8%]"
        >
          <Marked tone="gap">{t("missing")}</Marked>{" "}
          <span lang="en">{lines.feedback}</span>
          <Meaning>{t("meaning.feedback")}</Meaning>
        </SpeechBubble>
      </DiveCard>

      <DiveCard
        src={`/landing/${locale}/roadmap.webp`}
        alt={t("stops.again.alt")}
      >
        <SpeechBubble
          mine
          shown={stop === 4}
          who={t("youNextTime")}
          className="top-[12%] left-[-8%]"
        >
          <span lang="en">{lines.betterAnswer}</span>
        </SpeechBubble>
        <SpeechBubble
          shown={stop === 4}
          order={1}
          className="right-[-3%] bottom-[-6%]"
        >
          <BubbleScore value={lines.nextScore} shown={stop === 4} />
          <Marked tone="better">+{lines.nextScore - lines.firstScore}</Marked>
        </SpeechBubble>
      </DiveCard>
    </>
  );
}

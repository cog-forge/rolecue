"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import { candidates } from "../../lib/interview-lines";
import { landingFocus } from "../rolecue-landing-styles";
import { VoiceRibbon } from "./voice-ribbon";

const oneDecimal = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

/** Three answers to one question. The one you point at speaks up and shows what was said. */
export function CandidateVoices() {
  const t = useTranslations("public.landing.recruiters");
  const fmt = useFormatters();
  const [speaking, setSpeaking] = useState(0);
  return (
    <ul className="m-0 list-none border-b border-(--rolecue-border) p-0">
      {candidates.map(
        ({ id, name, score, answer, substance, color }, index) => {
          const on = index === speaking;
          return (
            <li key={id} className="border-t border-(--rolecue-border)">
              <button
                type="button"
                aria-expanded={on}
                onClick={() => setSpeaking(index)}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setSpeaking(index);
                }}
                className={cn(
                  landingFocus,
                  "group/voice grid w-full cursor-pointer grid-cols-[230px_minmax(0,1fr)_150px] items-center gap-x-7 rounded-lg text-left text-(--rolecue-ink) max-[860px]:grid-cols-[minmax(0,1fr)_auto] max-[860px]:pt-4",
                )}
              >
                <span className="text-[23px] leading-tight font-extrabold tracking-[-0.02em]">
                  {name}
                </span>
                <VoiceRibbon
                  substance={substance}
                  color={color}
                  phase={index}
                  loud={on}
                  className={cn(
                    "transition-[height,opacity] duration-(--duration-slow) ease-(--ease-smooth-out) motion-reduce:transition-none max-[860px]:col-span-2 max-[860px]:row-start-2",
                    on
                      ? "h-52.5 max-[860px]:h-32.5"
                      : "h-37.5 opacity-50 group-hover/voice:opacity-85 max-[860px]:h-22.5",
                  )}
                />
                <span className="text-right text-[58px] leading-none font-[850] tracking-[-0.045em] tabular-nums max-[860px]:text-[44px]">
                  {fmt.number(score, oneDecimal)}
                </span>
                <span
                  className={cn(
                    "col-start-2 grid transition-[grid-template-rows] duration-(--duration-slow) ease-(--ease-smooth-out) motion-reduce:transition-none max-[860px]:col-span-2 max-[860px]:col-start-1",
                    on ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                  )}
                >
                  <span className={cn("overflow-hidden", !on && "invisible")}>
                    <span
                      lang="en"
                      className="block text-[22px] leading-[1.35] font-semibold max-[860px]:text-[19px]"
                    >
                      “{answer}”
                    </span>
                    <span className="block pt-1.5 pb-7 text-[17px] font-medium text-(--rolecue-ink-muted)">
                      {t(`notes.${id}`)}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        },
      )}
    </ul>
  );
}

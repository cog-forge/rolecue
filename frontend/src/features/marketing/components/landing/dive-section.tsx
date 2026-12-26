"use client";

import { useTranslations } from "next-intl";
import { DepthGauge } from "./depth-gauge";
import { DiveBackdrop } from "./dive-backdrop";
import { DiveCards } from "./dive-cards";
import { DiveCopy } from "./dive-copy";
import { DiveCue } from "./dive-cue";
import { useDiveScene } from "./use-dive-scene";

const words = ["role", "answer", "followUp", "report", "again"] as const;

/** One practice session told as a dive with Cue: down to the hardest question, and back up with a better answer. */
export function DiveSection() {
  const t = useTranslations("public.landing.dive");
  const { section, scene, drum, word, fish, torch, cue, water, stop, goTo } =
    useDiveScene();
  return (
    <section
      ref={section}
      id="how"
      aria-labelledby="landing-how-title"
      className="relative h-[760vh]"
    >
      <h2 id="landing-how-title" className="sr-only">
        {t("title")}
      </h2>
      <div
        ref={scene}
        className="sticky top-0 isolate h-svh overflow-hidden [--card:min(50vw,820px)] [--depth:0] max-[860px]:[--card:80vw]"
      >
        <DiveBackdrop
          word={t(`stops.${words[Math.max(stop, 0)]}.word`)}
          wordRef={word}
          fishRef={fish}
          torchRef={torch}
          waterRef={water}
        />
        <div
          ref={drum}
          className="absolute top-[51%] left-[56%] z-30 max-[860px]:top-[64%] max-[860px]:left-[46%]"
        >
          <DiveCards stop={stop} />
        </div>
        <DiveCopy stop={stop} />
        <DiveCue ref={cue} stop={stop} />
        <DepthGauge stop={stop} onPick={goTo} />
      </div>
    </section>
  );
}

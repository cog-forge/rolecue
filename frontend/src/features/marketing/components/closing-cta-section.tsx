"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { LandingCtaLink } from "./landing-cta-link";
import { landingContainer } from "./rolecue-landing-styles";

const ease = [0.22, 1, 0.36, 1] as const;

/** A single light opens above the final invitation when it enters the viewport. */
export function ClosingCtaSection() {
  const t = useTranslations("public.landing.closing");
  const reducedMotion = useReducedMotion();
  const lighting = {
    dim: { opacity: 0, scaleX: 0.48 },
    lit: { opacity: 1, scaleX: 1 },
  };

  return (
    <motion.section
      id="start"
      aria-labelledby="closing-cta-title"
      initial={reducedMotion ? false : "dim"}
      whileInView="lit"
      viewport={{ once: true, amount: 0.5, margin: "0px 0px -10% 0px" }}
      transition={{ duration: reducedMotion ? 0 : 1.2, ease }}
      className="relative isolate flex min-h-[clamp(36rem,70svh,44rem)] scroll-mt-20 items-center justify-center overflow-hidden py-24 max-[760px]:min-h-144"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <motion.div
          variants={{ dim: { opacity: 0 }, lit: { opacity: 1 } }}
          transition={{ duration: reducedMotion ? 0 : 1.35, ease }}
          className="absolute inset-0 bg-[radial-gradient(ellipse_70%_65%_at_50%_28%,var(--rolecue-hero-surface)_0%,transparent_78%)]"
        />
        <motion.div
          variants={lighting}
          transition={{ duration: reducedMotion ? 0 : 1.35, ease }}
          className="absolute top-16 left-1/2 h-72 w-[min(66rem,140%)] -translate-x-1/2 [mask-image:linear-gradient(to_bottom,black_20%,transparent)] max-[760px]:top-12 max-[760px]:h-64"
        >
          <div className="absolute top-0 right-1/2 h-full w-1/2 bg-[conic-gradient(from_70deg_at_center_top,transparent_0deg,color-mix(in_srgb,var(--rolecue-brand-blue)_28%,var(--rolecue-hero-surface))_20deg,transparent_110deg)] [mask-image:linear-gradient(to_right,transparent,black_65%)]" />
          <div className="absolute top-0 left-1/2 h-full w-1/2 bg-[conic-gradient(from_290deg_at_center_top,transparent_0deg,transparent_250deg,color-mix(in_srgb,var(--rolecue-brand-blue)_28%,var(--rolecue-hero-surface))_340deg,transparent_360deg)] [mask-image:linear-gradient(to_left,transparent,black_65%)]" />
        </motion.div>
        <motion.div
          variants={lighting}
          transition={{ duration: reducedMotion ? 0 : 1.1, ease }}
          className="absolute top-12 left-1/2 h-40 w-[min(34rem,78%)] -translate-x-1/2 rounded-[50%] bg-[color-mix(in_srgb,var(--rolecue-brand-blue)_24%,var(--rolecue-hero-surface))]/85 blur-[46px] max-[760px]:top-8 max-[760px]:h-32"
        />
        <motion.div
          variants={lighting}
          transition={{ duration: reducedMotion ? 0 : 1, ease }}
          className="absolute top-16 left-1/2 h-px w-[min(32rem,68%)] -translate-x-1/2 bg-[color-mix(in_srgb,var(--rolecue-brand-blue)_42%,var(--rolecue-hero-surface))] shadow-[0_2px_16px_2px_var(--rolecue-hero-surface)] max-[760px]:top-12"
        />
      </div>

      <motion.div
        variants={{
          dim: { opacity: 0, y: 36 },
          lit: { opacity: 1, y: 0 },
        }}
        transition={{
          duration: reducedMotion ? 0 : 0.9,
          delay: reducedMotion ? 0 : 0.18,
          ease,
        }}
        className={cn(landingContainer, "pt-16 text-center max-[760px]:pt-12")}
      >
        <h2
          id="closing-cta-title"
          className="mx-auto m-0 max-w-[16ch] text-balance text-[clamp(2.7rem,6vw,5.5rem)] leading-[1.04] tracking-[-0.055em] font-(--rolecue-weight-heading)"
        >
          {t("titleLine1")}
          <br />
          {t("titleLine2")}
        </h2>
        <p className="mx-auto mt-6 mb-0 max-w-[34ch] text-balance text-[clamp(1.05rem,1.7vw,1.35rem)] leading-relaxed text-(--rolecue-ink-muted)">
          {t("text")}
        </p>
        <LandingCtaLink
          href={routes.register}
          className="group/closing relative isolate mt-9 h-16 w-full max-w-72 gap-5 overflow-hidden rounded-2xl px-8 text-lg sm:w-auto sm:min-w-72"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-2/5 -translate-x-full bg-[linear-gradient(110deg,transparent,color-mix(in_srgb,var(--rolecue-on-primary)_24%,transparent),transparent)] transition-[translate] duration-(--glare-duration) ease-[cubic-bezier(0.16,1,0.3,1)] [--glare-duration:0ms] group-hover/closing:translate-x-[250%] group-hover/closing:[--glare-duration:250ms] group-focus-visible/closing:translate-x-[250%] group-focus-visible/closing:[--glare-duration:250ms] motion-reduce:hidden"
          />
          {t("cta")}
          <ArrowRight aria-hidden="true" className="size-5" strokeWidth={1.7} />
        </LandingCtaLink>
      </motion.div>
    </motion.section>
  );
}

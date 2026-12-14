"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { landingButtonFocus } from "./rolecue-landing-styles";

const MotionLink = motion.create(Link);

export function LandingCtaLink({
  className,
  ...props
}: Pick<ComponentProps<typeof Link>, "href" | "children" | "className">) {
  const reducedMotion = useReducedMotion();

  return (
    <Button
      asChild
      className={cn(
        landingButtonFocus,
        "cursor-pointer border-(--rolecue-on-primary)/20 bg-(--rolecue-button-primary) font-semibold text-(--rolecue-on-primary) shadow-(--rolecue-shadow-low) transition-[background-color,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-(--rolecue-button-primary-hover) hover:shadow-(--rolecue-shadow-float) motion-safe:hover:not-disabled:scale-100 motion-safe:active:not-aria-[haspopup]:scale-100 motion-reduce:transform-none! motion-reduce:transition-none!",
        className,
      )}
    >
      <MotionLink
        {...props}
        whileTap={reducedMotion ? undefined : { scale: 0.98 }}
        transition={{ duration: 0.12, ease: "easeOut" }}
      />
    </Button>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { mix } from "../../lib/scroll-math";
import { drawRibbon, type Ribbon } from "../../lib/voice-ribbon";
import { reducedMotion } from "./landing-media";

/** A candidate's voice. It is drawn only while it is on screen, and it stands still when motion is reduced. */
export function VoiceRibbon({
  substance,
  color,
  phase,
  loud,
  className,
}: Ribbon & { loud: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const loudness = useRef(loud ? 1 : 0.5);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const still = reducedMotion();
    let request = 0;
    const paint = (time: number) => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      const sharpness = Math.min(devicePixelRatio, 2);
      const pixels = Math.round(width * sharpness);
      if (
        element.width !== pixels ||
        element.height !== Math.round(height * sharpness)
      ) {
        element.width = pixels;
        element.height = Math.round(height * sharpness);
      }
      context.setTransform(sharpness, 0, 0, sharpness, 0, 0);
      const target = loud ? 1 : 0.6;
      loudness.current = still ? target : mix(loudness.current, target, 0.08);
      drawRibbon(
        context,
        { substance, color, phase },
        { width, height },
        loudness.current,
        still ? 2 : time / 1000,
      );
      if (!still) request = requestAnimationFrame(paint);
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry.isIntersecting) request = requestAnimationFrame(paint);
    });
    // Without motion nothing redraws the ribbon, so a new size has to.
    const fit = new ResizeObserver(() => {
      if (!still) return;
      cancelAnimationFrame(request);
      request = requestAnimationFrame(paint);
    });
    watch.observe(element);
    fit.observe(element);
    return () => {
      cancelAnimationFrame(request);
      watch.disconnect();
      fit.disconnect();
    };
  }, [substance, color, phase, loud]);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className={cn("block w-full", className)}
    />
  );
}

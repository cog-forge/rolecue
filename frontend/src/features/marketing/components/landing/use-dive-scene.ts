"use client";

import { useEffect, useRef, useState } from "react";
import {
  drawBubble,
  makeBubbles,
  moveBubble,
  type Bubble,
} from "../../lib/bubbles";
import {
  activeStop,
  cardPose,
  cuePoint,
  diveDepth,
  diveExit,
  divePosition,
  dwell,
  stopProgress,
} from "../../lib/dive-motion";
import { clamp, mix, sectionProgress } from "../../lib/scroll-math";
import { reducedMotion, smallScreen } from "./landing-media";

/**
 * Moves the dive as the page scrolls. What moves on every frame (the pictures, Cue, the bubbles, the light) is written
 * straight to the elements; React only hears when the page reaches another stop.
 */
export function useDiveScene() {
  const section = useRef<HTMLElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const drum = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLDivElement>(null);
  const fish = useRef<SVGSVGElement>(null);
  const torch = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLDivElement>(null);
  const water = useRef<HTMLCanvasElement>(null);
  const [stop, setStop] = useState(-1);

  useEffect(() => {
    const root = section.current;
    if (!root) return;
    const still = reducedMotion();
    const pointer = { x: innerWidth * 0.6, y: innerHeight * 0.5 };
    const light = { ...pointer };
    let bubbles: Bubble[] = [];
    let position: number | null = null;
    let request = 0;

    const fit = () => {
      const canvas = water.current;
      if (!canvas) return;
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
      bubbles = still
        ? []
        : makeBubbles(smallScreen() ? 22 : 46, canvas.width, canvas.height);
    };

    const paint = (time: number) => {
      const box = root.getBoundingClientRect();
      const small = smallScreen();
      const goal = divePosition(
        sectionProgress(box.top, box.height, innerHeight),
      );
      // The scene follows the scroll with a little drag, as things do under water.
      position ??= goal;
      const step = goal - position;
      position += still ? step : step * 0.11;
      const eased = dwell(position);
      setStop(activeStop(position));
      scene.current?.style.setProperty("--depth", diveDepth(eased).toFixed(3));

      const cards = [...(drum.current?.children ?? [])] as HTMLElement[];
      cards.forEach((card, index) => {
        const pose = cardPose(index - eased, card.offsetWidth, small);
        const front = index === Math.round(eased);
        card.style.transform = still ? "none" : pose.transform;
        card.style.opacity = String(still ? Number(front) : pose.opacity);
        card.style.visibility = pose.opacity > 0 ? "visible" : "hidden";
        card.style.zIndex = String(pose.zIndex);
      });

      if (cue.current) {
        const at = cuePoint(eased, small);
        const sway = still ? 0 : Math.sin(time / 900) * 10;
        const lean = still ? 0 : clamp(step * 14, -18, 18);
        const rise = diveExit(position) * innerHeight * 0.2;
        cue.current.style.transform = `translate3d(${at.x * innerWidth}px,${at.y * innerHeight + sway - rise}px,0) rotate(${lean}deg)`;
      }
      if (word.current)
        word.current.style.transform = `translate3d(${mix(8, -34, (eased + 0.55) / 5)}vw,-50%,0)`;
      if (still) return;

      if (fish.current) {
        const along = (time / 38000 + eased * 0.09) % 1;
        fish.current.style.transform = `translate3d(${innerWidth * (1.1 - along * 1.4)}px,${innerHeight * (0.2 + 0.08 * Math.sin(eased * 2))}px,0)`;
      }
      if (torch.current) {
        light.x = mix(light.x, pointer.x, 0.09);
        light.y = mix(light.y, pointer.y, 0.09);
        torch.current.style.transform = `translate3d(${light.x}px,${light.y}px,0)`;
      }
      const canvas = water.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const bubble of bubbles) {
        moveBubble(bubble, time, step, canvas.height);
        drawBubble(context, bubble);
      }
    };

    const loop = (time: number) => {
      paint(time);
      request = requestAnimationFrame(loop);
    };
    // Without motion the scene is drawn again only when the page has moved.
    const redraw = () => {
      if (!still) return;
      cancelAnimationFrame(request);
      request = requestAnimationFrame(paint);
    };
    const resize = () => {
      fit();
      redraw();
    };
    const follow = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (!entry.isIntersecting) return;
      request = requestAnimationFrame(still ? paint : loop);
    });

    fit();
    watch.observe(root);
    addEventListener("scroll", redraw, { passive: true });
    addEventListener("resize", resize);
    addEventListener("pointermove", follow, { passive: true });
    return () => {
      cancelAnimationFrame(request);
      watch.disconnect();
      removeEventListener("scroll", redraw);
      removeEventListener("resize", resize);
      removeEventListener("pointermove", follow);
    };
  }, []);

  const goTo = (target: number) => {
    const root = section.current;
    if (!root) return;
    window.scrollTo({
      top:
        root.offsetTop +
        (root.offsetHeight - innerHeight) * stopProgress(target),
      behavior: reducedMotion() ? "auto" : "smooth",
    });
  };

  return { section, scene, drum, word, fish, torch, cue, water, stop, goTo };
}

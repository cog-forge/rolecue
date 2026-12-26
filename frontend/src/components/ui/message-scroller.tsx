"use client";

// Adapted from Pasta UI Message Scroller (MIT), Copyright (c) 2026 Pasta UI.
// https://github.com/syeddhasnainn/pastaui/blob/main/src/components/ai/message-scroller.tsx
// License: docs/LICENSE-PastaUI.txt
import * as React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ArrowDown } from "lucide-react";
import { useTranslations } from "next-intl";

const HORIZONTAL_WAVE = [2.8, 2.15, 1.55, 1.2];
const VERTICAL_WAVE = [1.4, 1.22, 1.1, 1.04];

interface MessageScrollerMessage {
  content: string;
  from?: "assistant" | "system" | "user";
  id: string;
}

interface MessageScrollerProps extends Omit<
  React.ComponentProps<"section">,
  "children"
> {
  activeId?: string;
  messages: MessageScrollerMessage[];
  onMessageSelect?: (message: MessageScrollerMessage) => void;
  renderMessage: (message: MessageScrollerMessage) => React.ReactNode;
  emptyState?: React.ReactNode;
}

function getWaveScale(
  index: number,
  hoveredIndex: number | null,
  wave: number[],
) {
  if (hoveredIndex === null) return 1;
  return wave[Math.abs(index - hoveredIndex)] ?? 1;
}

function MessageScroller({
  activeId,
  className,
  messages,
  onMessageSelect,
  renderMessage,
  emptyState,
  ...props
}: MessageScrollerProps) {
  const t = useTranslations("common.messageScroller");
  const [following, setFollowing] = useState(true);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState(
    activeId ??
      messages.find((message) => (message.from ?? "user") === "user")?.id,
  );
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const messageElements = useRef(new Map<string, HTMLDivElement>());
  const viewportRef = useRef<HTMLDivElement>(null);

  const currentMessageId = activeId ?? selectedId;
  const userMessages = messages.filter(
    (message) => (message.from ?? "user") === "user",
  );

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && following) viewport.scrollTop = viewport.scrollHeight;
  }, [messages, following]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let frame = 0;

    function updatePosition() {
      if (!viewport) return;
      const bounds = viewport.getBoundingClientRect();
      const center = bounds.top + viewport.clientHeight / 2;
      const visible: string[] = [];
      let nearestId: string | undefined;
      let nearestDistance = Infinity;

      for (const message of messages) {
        if ((message.from ?? "user") !== "user") continue;
        const element = messageElements.current.get(message.id);
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        if (
          rect.bottom > bounds.top &&
          rect.top < bounds.top + viewport.clientHeight
        ) {
          visible.push(message.id);
        }
        const distance = Math.abs(rect.top + rect.height / 2 - center);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestId = message.id;
        }
      }

      setSelectedId(nearestId);
      setVisibleIds((previous) =>
        previous.length === visible.length &&
        previous.every((id, index) => id === visible[index])
          ? previous
          : visible,
      );
    }

    function scrollChanged() {
      if (viewport)
        setFollowing(
          viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <
            48,
        );
      scheduleUpdate();
    }
    function scheduleUpdate() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updatePosition);
    }

    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(viewport);
    for (const element of messageElements.current.values())
      observer.observe(element);
    viewport.addEventListener("scroll", scrollChanged, { passive: true });
    updatePosition();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport.removeEventListener("scroll", scrollChanged);
    };
  }, [messages]);

  function selectMessage(message: MessageScrollerMessage) {
    const viewport = viewportRef.current;
    const target = messageElements.current.get(message.id);

    if (viewport && target) {
      const viewportBounds = viewport.getBoundingClientRect();
      const targetBounds = target.getBoundingClientRect();
      const top =
        viewport.scrollTop +
        targetBounds.top -
        viewportBounds.top -
        viewport.clientHeight / 2 +
        targetBounds.height / 2;

      viewport.scrollTo({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        top,
      });
    }

    onMessageSelect?.(message);
  }

  return (
    <TooltipProvider>
      <section
        className={cn("relative flex h-60 w-full overflow-hidden", className)}
        data-slot="message-scroller"
        {...props}
      >
        <nav
          aria-label={t("userNavigation")}
          className="absolute inset-y-0 left-3 z-10 flex w-6 flex-col justify-center gap-0.5 py-2"
          onPointerLeave={() => setHoveredIndex(null)}
        >
          {userMessages.map((message, index) => {
            const isActive = message.id === currentMessageId;
            const isVisible = visibleIds.includes(message.id);
            const isHovered = index === hoveredIndex;
            const scaleX = getWaveScale(index, hoveredIndex, HORIZONTAL_WAVE);
            const scaleY = getWaveScale(index, hoveredIndex, VERTICAL_WAVE);

            return (
              <Tooltip key={message.id} open={isHovered}>
                <TooltipTrigger
                  aria-current={isActive ? "true" : undefined}
                  aria-label={t("jumpToMessage", { message: message.content })}
                  className="flex h-2.5 w-full items-center rounded-sm border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  onBlur={() => setHoveredIndex(null)}
                  onClick={() => selectMessage(message)}
                  onFocus={() => setHoveredIndex(index)}
                  onPointerEnter={() => setHoveredIndex(index)}
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "block h-0.5 w-3 origin-left rounded-full bg-muted-foreground/35 opacity-80 transition-[transform,background-color,opacity] duration-(--duration-fast) ease-(--ease-smooth-out) will-change-transform motion-reduce:transition-[background-color,opacity]",
                      (isVisible || isActive || isHovered) &&
                        "bg-foreground opacity-100",
                    )}
                    style={{ transform: `scaleX(${scaleX}) scaleY(${scaleY})` }}
                  />
                </TooltipTrigger>
                <TooltipContent
                  className="w-64 max-w-[calc(100vw-5rem)] bg-transparent p-0 text-foreground shadow-none [&>:last-child]:hidden"
                  side="right"
                  sideOffset={12}
                >
                  <div className="rounded-xl border border-white/15 bg-neutral-900/95 p-3 text-xs text-white">
                    {message.content}
                  </div>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </nav>

        <div
          ref={viewportRef}
          role="log"
          aria-label={t("log")}
          aria-live="polite"
          aria-relevant="additions"
          tabIndex={0}
          className="h-full min-w-0 flex-1 [scrollbar-width:none] overflow-y-auto overscroll-contain  py-5 pr-5 pl-12 [&::-webkit-scrollbar]:hidden"
          data-slot="message-scroller-viewport"
        >
          <div className="flex flex-col gap-5">
            {messages.length === 0 ? emptyState : null}
            {messages.map((message) => (
              <div
                key={message.id}
                ref={(element) => {
                  if (element) messageElements.current.set(message.id, element);
                  else messageElements.current.delete(message.id);
                }}
                data-message-id={message.id}
              >
                {renderMessage(message)}
              </div>
            ))}
          </div>
        </div>
        {!following && (
          <Button
            type="button"
            aria-label={t("jumpToLatest")}
            variant="secondary"
            className="absolute right-4 bottom-4 h-10 rounded-full text-xs shadow-lg"
            onClick={() => setFollowing(true)}
          >
            <ArrowDown aria-hidden />
            {t("latest")}
          </Button>
        )}
      </section>
    </TooltipProvider>
  );
}

export { MessageScroller };
export type { MessageScrollerMessage, MessageScrollerProps };

"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Clock, Film, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getApplicationVideoTimeline } from "../api/analytics";
import { useDifficulty } from "../hooks/use-difficulty";

interface VideoQuestionTimelineCardProps {
  postingId: string;
  applicationId: string;
  onSeek?: (ms: number) => void;
}

const EVENT_TYPES = [
  "PHONE_USAGE",
  "DOCUMENT_USAGE",
  "PARTICIPANT_ABSENT",
  "EXTERNAL_INTERACTION",
  "CAMERA_OBSTRUCTED",
  "LOOKING_AWAY",
  "OTHER",
] as const;
type EventType = (typeof EVENT_TYPES)[number];

function formatOffset(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VideoQuestionTimelineCard({
  postingId,
  applicationId,
  onSeek,
}: VideoQuestionTimelineCardProps) {
  const t = useTranslations("recruiter.insights.timeline");
  const tEvents = useTranslations("recruiter.applications.analysis.types");
  const difficulty = useDifficulty();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", "video-timeline", postingId, applicationId],
    queryFn: () => getApplicationVideoTimeline(postingId, applicationId),
    retry: false,
  });

  if (
    isLoading ||
    isError ||
    !data ||
    !Array.isArray(data.chapters) ||
    data.chapters.length === 0
  ) {
    return null;
  }

  const eventLabel = (type: string) =>
    EVENT_TYPES.includes(type as EventType)
      ? tEvents(type as EventType)
      : type.replaceAll("_", " ");

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Film className="size-4 shrink-0 text-primary" aria-hidden />
          <h3 className="text-lg font-semibold">{t("title")}</h3>
          {!data.clock_exact && (
            <Badge variant="outline" className="text-[10px]">
              {t("estimated")}
            </Badge>
          )}
        </div>
        <span className="text-[11px] text-muted-foreground">
          {t("disclaimer")}
        </span>
      </div>

      <div className="divide-y rounded-xl border text-xs">
        {data.chapters.map((ch) => (
          <div key={ch.question_number} className="space-y-2 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="contents">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-11 shrink-0 gap-1 px-2 font-mono text-[11px]"
                  onClick={() => onSeek?.(ch.start_ms)}
                >
                  <Play className="size-2.5" aria-hidden />
                  {formatOffset(ch.start_ms)}
                </Button>
                <span className="font-semibold">
                  {t("question", { number: ch.question_number })}
                </span>
                <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                  {difficulty(ch.difficulty)}
                </Badge>
                <p className="order-last w-full text-sm wrap-anywhere sm:order-none sm:min-w-0 sm:flex-1">
                  {ch.question_text}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-2 tabular-nums">
                {ch.score !== null && (
                  <span className="font-semibold">
                    {Math.round(ch.score)}/100
                  </span>
                )}
                {ch.events.length > 0 && (
                  <Badge
                    variant="outline"
                    className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                  >
                    {t("observations", { count: ch.events.length })}
                  </Badge>
                )}
              </div>
            </div>

            {ch.events.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pl-14">
                {ch.events.map((ev, idx) =>
                  ev.start_ms !== null ? (
                    <button
                      key={`${ev.type}-${ev.start_ms}-${idx}`}
                      type="button"
                      onClick={() => onSeek?.(ev.start_ms!)}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-200"
                      title={ev.evidence}
                    >
                      <Clock className="size-2.5" aria-hidden />
                      {formatOffset(ev.start_ms)} · {eventLabel(ev.type)}
                    </button>
                  ) : (
                    <span
                      key={`${ev.type}-notime-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200"
                      title={ev.evidence}
                    >
                      {eventLabel(ev.type)}
                    </span>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {Array.isArray(data.unaligned_events) &&
        data.unaligned_events.length > 0 && (
          <div className="space-y-1.5 rounded-xl border bg-muted/20 p-3 text-xs">
            <p className="font-semibold text-muted-foreground">
              {t("other", { count: data.unaligned_events.length })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {data.unaligned_events.map((ev, idx) =>
                ev.start_ms !== null ? (
                  <button
                    key={`unaligned-${ev.type}-${ev.start_ms}-${idx}`}
                    type="button"
                    onClick={() => onSeek?.(ev.start_ms!)}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-200"
                    title={ev.evidence}
                  >
                    <Clock className="size-2.5" aria-hidden />
                    {formatOffset(ev.start_ms)} · {eventLabel(ev.type)}
                  </button>
                ) : (
                  <span
                    key={`unaligned-${ev.type}-notime-${idx}`}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200"
                    title={ev.evidence}
                  >
                    {eventLabel(ev.type)}
                  </span>
                ),
              )}
            </div>
          </div>
        )}
    </section>
  );
}

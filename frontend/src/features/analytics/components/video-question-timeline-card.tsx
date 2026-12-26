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
    <section className="space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Film className="size-4 shrink-0 text-primary" aria-hidden />
          <h3 className="text-lg font-bold">{t("title")}</h3>
          {!data.clock_exact && (
            <Badge variant="outline" className="text-xs">
              {t("estimated")}
            </Badge>
          )}
        </div>
        <span className="text-xs text-muted-foreground">{t("disclaimer")}</span>
      </div>

      <div className="divide-y rounded-2xl text-xs bg-card shadow-card ring-1 ring-border/70">
        {data.chapters.map((ch) => (
          <div key={ch.question_number} className="space-y-2 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="contents">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-11 shrink-0 gap-1 px-2 font-mono text-xs"
                  onClick={() => onSeek?.(ch.start_ms)}
                >
                  <Play className="size-2.5" aria-hidden />
                  {formatOffset(ch.start_ms)}
                </Button>
                <span className="font-semibold">
                  {t("question", { number: ch.question_number })}
                </span>
                <Badge variant="outline" className="h-5 px-1.5 text-xs">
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
                    className="border-tone-sun/25 bg-tone-sun-soft text-tone-sun"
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
                      className="inline-flex items-center gap-1 rounded-full border border-tone-sun/25 bg-tone-sun-soft px-2.5 py-0.5 text-xs font-medium text-tone-sun hover:bg-tone-sun-soft"
                      title={ev.evidence}
                    >
                      <Clock className="size-2.5" aria-hidden />
                      {formatOffset(ev.start_ms)} · {eventLabel(ev.type)}
                    </button>
                  ) : (
                    <span
                      key={`${ev.type}-notime-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full border border-tone-sun/25 bg-tone-sun-soft px-2.5 py-0.5 text-xs font-medium text-tone-sun"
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
          <div className="space-y-1.5 rounded-xl bg-muted p-3 text-xs">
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
                    className="inline-flex items-center gap-1 rounded-full border border-tone-sun/25 bg-tone-sun-soft px-2.5 py-0.5 text-xs font-medium text-tone-sun hover:bg-tone-sun-soft"
                    title={ev.evidence}
                  >
                    <Clock className="size-2.5" aria-hidden />
                    {formatOffset(ev.start_ms)} · {eventLabel(ev.type)}
                  </button>
                ) : (
                  <span
                    key={`unaligned-${ev.type}-notime-${idx}`}
                    className="inline-flex items-center gap-1 rounded-full border border-tone-sun/25 bg-tone-sun-soft px-2.5 py-0.5 text-xs font-medium text-tone-sun"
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

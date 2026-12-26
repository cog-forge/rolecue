"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getReusableBankAnalytics } from "../api/analytics";

const TAG_STYLES: Record<string, string> = {
  calibrated: "border-tone-mint/25 bg-tone-mint-soft text-tone-mint",
  too_hard: "border-tone-rose/25 bg-tone-rose-soft text-tone-rose",
  too_easy: "border-tone-sky/25 bg-tone-sky-soft text-tone-sky",
  unclear_wording: "border-tone-sun/25 bg-tone-sun-soft text-tone-sun",
  low_discrimination: "border-tone-sun/25 bg-tone-sun-soft text-tone-sun",
};

export function ReusableBankCalibrationStrip() {
  const [expanded, setExpanded] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["recruiter", "reusable-bank-analytics"],
    queryFn: () => getReusableBankAnalytics(),
  });

  if (
    isLoading ||
    isError ||
    !data ||
    !data.summary ||
    !Array.isArray(data.items) ||
    data.summary.with_data_count === 0
  ) {
    return null;
  }

  const readyItems = data.items.filter((i) => i.status === "ready");

  return (
    <section className="space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <BarChart3 className="size-4 text-primary" aria-hidden />
          <span className="font-semibold">Empirical Calibration</span>
          <span className="text-muted-foreground">
            {data.summary.with_data_count} / {data.summary.total_active}{" "}
            questions with data (n ≥ 5)
          </span>
          {data.summary.needs_attention_count > 0 && (
            <Badge
              variant="outline"
              className="border-tone-sun/25 bg-tone-sun-soft text-tone-sun"
            >
              {data.summary.needs_attention_count} need calibration
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 text-xs"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Hide Details" : "View Calibration"}
          {expanded ? (
            <ChevronUp className="size-3.5" aria-hidden />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden />
          )}
        </Button>
      </div>

      {expanded && readyItems.length > 0 && (
        <div className="divide-y rounded-2xl text-xs bg-card shadow-card ring-1 ring-border/70">
          {readyItems.slice(0, 12).map((item) => (
            <div
              key={item.reusable_question_id}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 tabular-nums"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="capitalize">
                  {item.difficulty}
                </Badge>
                <span className="text-muted-foreground">
                  n={item.sample_count}
                </span>
                {item.calibration_tags.map((tag) => (
                  <Badge
                    key={tag}
                    variant="outline"
                    className={TAG_STYLES[tag] ?? ""}
                  >
                    {tag.replaceAll("_", " ")}
                  </Badge>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                <span>
                  Avg:{" "}
                  {item.avg_score !== null
                    ? `${Math.round(item.avg_score)}`
                    : "—"}
                </span>
                {item.score_stddev !== null && (
                  <span>σ: {item.score_stddev.toFixed(1)}</span>
                )}
                {item.skip_rate !== null && (
                  <span>Skip: {Math.round(item.skip_rate * 100)}%</span>
                )}
                {item.repeat_rate !== null && (
                  <span>Repeat: {Math.round(item.repeat_rate * 100)}%</span>
                )}
                {item.avg_follow_ups !== null && (
                  <span>Follow-ups: {item.avg_follow_ups.toFixed(1)}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

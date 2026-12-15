"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Mic,
  Radio,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAdminAnomalies, getAdminVoiceHealth } from "../api/analytics";

const ANOMALY_LABELS: Record<string, string> = {
  ai_cost_spike: "24h AI cost spike detected",
  evaluation_failure_cluster: "Cluster of failed interview evaluations",
  injection_surge: "Prompt-injection flagged sessions surge",
  posting_friction_spike: "High timeout / early-stop friction on open posting",
  quota_ceiling_cluster: "Multiple accounts hitting daily AI action limit",
};

export function AdminOpsTelemetryPanel() {
  const [showVoices, setShowVoices] = useState(false);

  const anomaliesQuery = useQuery({
    queryKey: ["admin", "anomalies"],
    queryFn: () => getAdminAnomalies(),
  });

  const voiceQuery = useQuery({
    queryKey: ["admin", "voice-health", 30],
    queryFn: () => getAdminVoiceHealth(30),
  });

  const anomalies = Array.isArray(anomaliesQuery.data?.anomalies)
    ? anomaliesQuery.data.anomalies
    : null;
  const voice = voiceQuery.data?.overall ? voiceQuery.data : null;

  if (!anomalies && !voice) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Operational Anomaly Strip */}
      {anomalies && (
        <section className="rounded-2xl border bg-card p-4">
          {anomalies.length === 0 ? (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              <span>Operational Health: Stable (0 anomalies detected)</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-amber-700 uppercase dark:text-amber-300">
                <AlertTriangle className="size-4" aria-hidden />
                Operational Anomalies ({anomalies.length})
              </div>
              <div className="space-y-2">
                {anomalies.slice(0, 5).map((a, idx) => (
                  <div
                    key={`${a.code}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={
                          a.severity === "critical"
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        }
                      >
                        {a.severity}
                      </Badge>
                      <span className="font-medium">
                        {ANOMALY_LABELS[a.code] ?? a.code}
                      </span>
                    </div>
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                    >
                      <Link href={a.link_path}>
                        Investigate
                        <ArrowRight className="ml-1 size-3" aria-hidden />
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Platform Voice, STT & Live Room Health Card */}
      {voice && (
        <section className="space-y-3 rounded-2xl border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="size-4 text-primary" aria-hidden />
              <h3 className="text-sm font-semibold">
                Platform Voice, STT &amp; Room Health ({voice.window_days}d)
              </h3>
            </div>
            {Array.isArray(voice.by_voice) && voice.by_voice.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 text-xs"
                onClick={() => setShowVoices((v) => !v)}
              >
                <Mic className="size-3.5" aria-hidden />
                {showVoices
                  ? "Hide Voice Breakdown"
                  : `By Voice (${voice.by_voice.length})`}
              </Button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6 text-xs">
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-muted-foreground">STT Failure</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {(voice.overall.stt_failure_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-muted-foreground">Low Confidence</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {(voice.overall.low_confidence_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-muted-foreground">Avg Retakes</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {voice.overall.avg_retake_count.toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-muted-foreground">Text Fallback</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {(voice.overall.text_fallback_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-muted-foreground">Reconnect Rate</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {(voice.overall.reconnect_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <p className="text-muted-foreground">Nudge Rate</p>
              <p className="mt-1 text-base font-bold tabular-nums">
                {(voice.overall.nudge_rate * 100).toFixed(1)}%
              </p>
            </div>
          </div>

          {showVoices &&
            Array.isArray(voice.by_voice) &&
            voice.by_voice.length > 0 && (
              <div className="divide-y rounded-xl border text-xs">
                {voice.by_voice.map((v) => (
                  <div
                    key={v.voice_id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 tabular-nums"
                  >
                    <span className="font-medium">
                      {v.voice_name}{" "}
                      <span className="text-muted-foreground">
                        (n={v.turn_count})
                      </span>
                    </span>
                    <div className="flex items-center gap-4 text-muted-foreground">
                      <span>Repeat: {(v.repeat_rate * 100).toFixed(1)}%</span>
                      <span>
                        Low conf: {(v.low_confidence_rate * 100).toFixed(1)}%
                      </span>
                      <span>Retakes: {v.avg_retake_count.toFixed(2)}</span>
                      <span>
                        Reconnect: {(v.reconnect_rate * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
        </section>
      )}
    </div>
  );
}

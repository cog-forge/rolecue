"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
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
import { SectionHeading } from "@/components/ui/section-heading";
import { getAdminAnomalies, getAdminVoiceHealth } from "../api/analytics";

const ANOMALY_KEYS = {
  ai_cost_spike: "anomalies.ai_cost_spike",
  evaluation_failure_cluster: "anomalies.evaluation_failure_cluster",
  injection_surge: "anomalies.injection_surge",
  posting_friction_spike: "anomalies.posting_friction_spike",
  quota_ceiling_cluster: "anomalies.quota_ceiling_cluster",
} as const;

type AnomalyCode = keyof typeof ANOMALY_KEYS;

function isKnownAnomaly(code: string): code is AnomalyCode {
  return code in ANOMALY_KEYS;
}

export function AdminOpsTelemetryPanel() {
  const t = useTranslations("admin.analytics.ops");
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
        <section className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4">
          {anomalies.length === 0 ? (
            <div className="flex items-center gap-2 text-xs font-medium text-tone-mint">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              <span>{t("stableHealth")}</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              <SectionHeading
                icon={AlertTriangle}
                title={t("anomaliesTitle", { count: anomalies.length })}
              />
              <div className="space-y-2">
                {anomalies.slice(0, 5).map((a, idx) => (
                  <div
                    key={`${a.code}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={
                          a.severity === "critical"
                            ? "border-tone-rose/25 bg-tone-rose-soft text-tone-rose"
                            : "border-tone-sun/25 bg-tone-sun-soft text-tone-sun"
                        }
                      >
                        {a.severity}
                      </Badge>
                      <span className="font-medium">
                        {isKnownAnomaly(a.code)
                          ? t(ANOMALY_KEYS[a.code])
                          : a.code}
                      </span>
                    </div>
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                    >
                      <Link href={a.link_path}>
                        {t("investigate")}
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
        <section className="space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5">
          <SectionHeading
            icon={Radio}
            title={t("voiceTitle", { days: voice.window_days })}
            hint={t("voiceHint")}
            actions={
              Array.isArray(voice.by_voice) && voice.by_voice.length > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => setShowVoices((v) => !v)}
                >
                  <Mic className="size-3.5" aria-hidden />
                  {showVoices
                    ? t("hideBreakdown")
                    : t("byVoice", { count: voice.by_voice.length })}
                </Button>
              ) : undefined
            }
          />

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6 text-xs">
            <div className="rounded-xl bg-muted p-3">
              <p className="text-muted-foreground">{t("sttFailure")}</p>
              <p className="mt-1 text-xl font-heading font-bold tabular-nums">
                {(voice.overall.stt_failure_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <p className="text-muted-foreground">{t("lowConfidence")}</p>
              <p className="mt-1 text-xl font-heading font-bold tabular-nums">
                {(voice.overall.low_confidence_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <p className="text-muted-foreground">{t("avgRetakes")}</p>
              <p className="mt-1 text-xl font-heading font-bold tabular-nums">
                {voice.overall.avg_retake_count.toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <p className="text-muted-foreground">{t("textFallback")}</p>
              <p className="mt-1 text-xl font-heading font-bold tabular-nums">
                {(voice.overall.text_fallback_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <p className="text-muted-foreground">{t("reconnectRate")}</p>
              <p className="mt-1 text-xl font-heading font-bold tabular-nums">
                {(voice.overall.reconnect_rate * 100).toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl bg-muted p-3">
              <p className="text-muted-foreground">{t("nudgeRate")}</p>
              <p className="mt-1 text-xl font-heading font-bold tabular-nums">
                {(voice.overall.nudge_rate * 100).toFixed(1)}%
              </p>
            </div>
          </div>

          {showVoices &&
            Array.isArray(voice.by_voice) &&
            voice.by_voice.length > 0 && (
              <div className="divide-y rounded-2xl text-xs bg-card shadow-card ring-1 ring-border/70">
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
                      <span>
                        {t("repeatLabel", {
                          rate: (v.repeat_rate * 100).toFixed(1),
                        })}
                      </span>
                      <span>
                        {t("lowConfLabel", {
                          rate: (v.low_confidence_rate * 100).toFixed(1),
                        })}
                      </span>
                      <span>
                        {t("retakesLabel", {
                          count: v.avg_retake_count.toFixed(2),
                        })}
                      </span>
                      <span>
                        {t("reconnectLabel", {
                          rate: (v.reconnect_rate * 100).toFixed(1),
                        })}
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

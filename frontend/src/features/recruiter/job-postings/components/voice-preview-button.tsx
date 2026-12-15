"use client";

import { Loader2, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { PlaybackIcon } from "@/components/icons/playback-icon";
import { Button } from "@/components/ui/button";
import { useVoicePreview } from "@/features/interview-setup/components/voice-picker";

// Plays the server's short sample of the chosen voice, so a recruiter can hear it before picking.
// Reuses the candidate picker's player: one sample at a time, fetched once per voice.
export function VoicePreviewButton({
  voiceId,
  name,
}: {
  voiceId: string | undefined;
  name: string;
}) {
  const t = useTranslations("recruiter.postings.form.interviewer");
  const preview = useVoicePreview();
  const mine = voiceId && preview.state.id === voiceId ? preview.state : null;
  const status = mine?.status ?? "idle";
  const label =
    status === "playing"
      ? t("previewStop", { name })
      : status === "loading"
        ? t("previewLoading", { name })
        : status === "error"
          ? t("previewError", { name })
          : t("previewPlay", { name });
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 shrink-0 cursor-pointer gap-2 rounded-md border-brand-primary/60 bg-brand-primary/10 px-3 font-semibold text-brand-primary-ink hover:bg-brand-primary/20 disabled:cursor-not-allowed"
      disabled={!voiceId}
      aria-label={label}
      title={voiceId ? label : t("previewPick")}
      onClick={() => voiceId && void preview.toggle(voiceId)}
    >
      {status === "loading" ? (
        <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
      ) : status === "error" ? (
        <TriangleAlert className="size-4" aria-hidden />
      ) : (
        <PlaybackIcon icon={status === "playing" ? "stop" : "play"} />
      )}
      <span className="hidden sm:inline">
        {status === "playing" ? t("previewStopShort") : t("previewShort")}
      </span>
    </Button>
  );
}

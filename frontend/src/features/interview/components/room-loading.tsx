"use client";

import { useTranslations } from "next-intl";
import { LoadingMorph } from "@/components/ui/loading-morph";

export function RoomLoading() {
  const t = useTranslations("candidate.interviewRoom");
  return (
    <LoadingMorph
      size="fullscreen"
      label={t("preparingRoom")}
      className="z-50 bg-(--rolecue-surface-dark) [&>p]:text-(--rolecue-on-dark)"
    />
  );
}

"use client";

import { useTranslations } from "next-intl";
import {
  companyInterviewerKey,
  getCompanyInterviewer,
} from "@/features/candidate/applications/api/company-interviewer";
import { memo, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AvatarViewer,
  type ExecutiveScene,
} from "@/components/avatar-viewer/avatar-viewer";
import {
  avatarKeys,
  getAvatar,
  roomModelQuery,
} from "@/features/avatar/api/inventory";
import type {
  AvatarPerformance,
  AvatarDirector,
} from "@/components/avatar-viewer/avatar-director";
import type { EnvironmentStatus } from "@/components/avatar-viewer/environment/environment-state";
import type { RoomDetails } from "../api/room-details";

export const InterviewerAvatar = memo(function InterviewerAvatar({
  executive,
  performance,
  onDirectorReady,
  userId,
  session,
  cameraView,
  atmosphere,
  viewResetSignal,
  onReadyChange,
  backgroundSrc,
  onEnvironmentStatusChange,
}: {
  executive?: ExecutiveScene;
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
  userId: string;
  session: RoomDetails;
  cameraView: "conversation" | "close";
  atmosphere: "warm" | "daylight" | "evening";
  viewResetSignal: number;
  onReadyChange: (ready: boolean) => void;
  backgroundSrc: string;
  onEnvironmentStatusChange: (status: EnvironmentStatus) => void;
}) {
  const t = useTranslations("candidate.applications.interviewer");
  const tAvatar = useTranslations("candidate.interviewRoom.avatar");
  const company = useQuery({
    queryKey: companyInterviewerKey(userId, session.id, true),
    queryFn: ({ signal }) => getCompanyInterviewer(session.id, signal, true),
    enabled: session.type === "recruitment",
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const avatarId = session.type === "practice" ? session.avatar_id : null;
  const detail = useQuery({
    queryKey: avatarKeys.detail(userId, avatarId ?? ""),
    queryFn: ({ signal }) => getAvatar(avatarId ?? "", signal),
    enabled: avatarId !== null,
    staleTime: 60_000,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const cache = useQueryClient();
  const access = useMemo(() => {
    const avatar = session.type === "practice" ? detail.data : undefined;
    const grant = avatar?.model_access ?? company.data?.model_access;
    if (!grant) return null;
    return {
      url: grant.url,
      method: grant.method,
      headers: grant.headers,
      expiresAt: grant.expires_at,
      readBytes: avatar
        ? () => cache.fetchQuery(roomModelQuery(userId, avatar))
        : undefined,
    };
  }, [cache, company.data, detail.data, session.type, userId]);
  const fallbackReason =
    session.type === "recruitment"
      ? company.isError
        ? t("roomFallback")
        : undefined
      : !avatarId
        ? tAvatar("notSelected")
        : detail.isError
          ? tAvatar("loadError")
          : undefined;

  return (
    <AvatarViewer
      executive={executive}
      performance={performance}
      onDirectorReady={onDirectorReady}
      access={fallbackReason ? null : access}
      label={
        session.type === "recruitment"
          ? (company.data?.name ?? t("roomLabel"))
          : detail.data?.name
            ? tAvatar("named", { name: detail.data.name })
            : tAvatar("default")
      }
      onAccessExpired={() => {
        if (session.type === "recruitment") void company.refetch();
        else void detail.refetch();
      }}
      fallbackReason={fallbackReason}
      backgroundSrc={backgroundSrc}
      onEnvironmentStatusChange={onEnvironmentStatusChange}
      presentation="interview"
      cameraView={cameraView}
      atmosphere={atmosphere}
      viewResetSignal={viewResetSignal}
      onReadyChange={onReadyChange}
    />
  );
});

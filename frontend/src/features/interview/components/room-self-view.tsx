"use client";
import { memo, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { LoaderCircle, VideoOff } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CameraSnapshot } from "../video/camera-capture";

export const RoomSelfView = memo(function RoomSelfView({
  camera,
  concealed,
  delayed,
}: {
  concealed?: boolean;
  delayed?: boolean;
  camera: CameraSnapshot;
}) {
  const t = useTranslations("candidate.interviewRoom.selfView");
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.srcObject = camera.stream;
    return () => {
      element.srcObject = null;
    };
  }, [camera.stream]);
  return (
    <aside
      inert={concealed}
      aria-label={t("regionLabel")}
      className={cn(
        "relative aspect-video w-28 shrink-0 self-end overflow-hidden rounded-2xl border border-white/15 bg-(--rolecue-surface-dark-raised)/90 text-(--rolecue-on-dark) motion-safe:transition-[opacity,scale] motion-safe:duration-300 sm:w-40 md:w-full lg:rounded-3xl",
        concealed ? "scale-95 opacity-0" : delayed && "delay-500",
      )}
    >
      {camera.stream ? (
        <video
          ref={video}
          aria-label={t("previewLabel")}
          autoPlay
          playsInline
          muted
          className="size-full -scale-x-100 rounded-[inherit] object-cover"
        />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 px-3 text-center">
          <span aria-hidden>
            {camera.status === "requesting" ? (
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <VideoOff className="size-5 text-(--rolecue-on-dark-muted)" />
            )}
          </span>
          <p className="text-xs text-(--rolecue-on-dark-muted)">
            {camera.status === "requesting"
              ? t("requesting")
              : camera.error
                ? t("unavailable")
                : t("off")}
          </p>
        </div>
      )}
    </aside>
  );
});

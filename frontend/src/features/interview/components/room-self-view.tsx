"use client";
import { memo, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { LoaderCircle, VideoOff } from "lucide-react";
import type { CameraSnapshot } from "../video/camera-capture";

export const RoomSelfView = memo(function RoomSelfView({
  camera,
  concealed,
  delayed,
  hideOnMobile = false,
}: {
  concealed?: boolean;
  delayed?: boolean;
  camera: CameraSnapshot;
  hideOnMobile?: boolean;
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
      className={`motion-safe:transition-[opacity,scale] motion-safe:duration-300 ${concealed ? "scale-95 opacity-0" : delayed ? "delay-500" : ""} absolute top-3 right-3 z-20 aspect-video w-28 rounded-2xl border border-white/15 bg-(--rolecue-surface-dark-raised)/90 text-(--rolecue-on-dark) sm:w-36 lg:relative lg:inset-auto lg:mt-auto lg:w-full lg:shrink-0 lg:bg-(--rolecue-surface-dark-raised) ${hideOnMobile ? "max-lg:hidden" : ""}`}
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
        <div className="flex size-full flex-col items-center justify-center gap-1 px-3 text-center lg:gap-2 lg:pb-5">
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
      <span
        className={`absolute bottom-2 left-3 rounded-md bg-(--rolecue-surface-dark)/75 px-2 py-0.5 text-xs lg:bottom-3 ${camera.stream ? "" : "max-lg:hidden"}`}
      >
        {t("you")}
      </span>
    </aside>
  );
});

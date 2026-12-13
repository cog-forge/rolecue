"use client";

import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Box, LoaderCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AvatarPerformance, AvatarDirector } from "./avatar-director";
import type { CanvasStatus } from "./avatar-canvas";
import type { EnvironmentStatus } from "./environment/environment-state";
import type { EnvironmentScene } from "./environment/scenes";
import { StudioBackdrop } from "./studio-backdrop";
import { canRenderEnvironments, isWebGLAvailable } from "./webgl";

export type ExecutiveScene = { entering: boolean; finish: () => void };
/** A temporary, private GET grant for one VRM file. */
export type ModelAccess = {
  url: string;
  method: "GET";
  headers: Record<string, string>;
  expiresAt: string;
};

export type AvatarModelSource =
  ModelAccess | { kind: "listing-preview"; bytes: ArrayBuffer };

const AvatarCanvas = dynamic(() => import("./avatar-canvas"), {
  ssr: false,
  loading: () => null,
});

const noSubscription = () => () => {};

const defaultCopy = {
  expired: "The preview link expired. Try again to get a fresh one.",
  network:
    "We couldn't download this avatar. Check your connection and try again.",
  invalid: "This avatar file couldn't be displayed.",
  unsupported: "3D preview isn't available on this device or browser.",
  stopped: "3D rendering stopped on this device.",
  startup: "3D preview couldn't start on this device.",
  loading: "Loading 3D preview…",
  retry: "Try again",
  reset: "Reset view",
};

/**
 * Reusable 3D VRM viewer: idle pose, orbit/zoom and reset, with a 2D fallback when WebGL or the model
 * fails. The owner supplies the grant and re-fetches it when `onAccessExpired` is called; one expiry is
 * recovered automatically, a second one in a row shows the error so it can't loop.
 */
export function AvatarViewer({
  executive,
  performance,
  onDirectorReady,
  access,
  label,
  onAccessExpired,
  className,
  fallbackReason,
  presentation = "preview",
  cameraView = "conversation",
  atmosphere = "warm",
  viewResetSignal = 0,
  onReadyChange,
  backgroundSrc,
  environment,
  onEnvironmentStatusChange,
  posterSrc,
  previewCopy,
  keyboardLabel,
}: {
  executive?: ExecutiveScene;
  performance?: AvatarPerformance;
  onDirectorReady?: (director: AvatarDirector | null) => void;
  access: AvatarModelSource | null;
  label: string;
  onAccessExpired?: () => void;
  className?: string;
  /** Known absence of an asset; omit while a grant is still loading. */
  fallbackReason?: string;
  presentation?: "preview" | "interview";
  cameraView?: "conversation" | "close";
  atmosphere?: "warm" | "daylight" | "evening";
  viewResetSignal?: number;
  onReadyChange?: (ready: boolean) => void;
  /** Still image of the room; it stays on screen while a 3D `environment` loads or if it can't. */
  backgroundSrc?: string;
  /** A photographic 3D room around the interviewer (interview presentation). */
  environment?: EnvironmentScene;
  onEnvironmentStatusChange?: (status: EnvironmentStatus) => void;
  posterSrc?: string;
  previewCopy?: Partial<typeof defaultCopy>;
  keyboardLabel?: string;
}) {
  const copy = { ...defaultCopy, ...previewCopy };
  const webgl = useSyncExternalStore(
    noSubscription,
    isWebGLAvailable,
    () => null,
  );
  const environmentCapable = useSyncExternalStore(
    noSubscription,
    canRenderEnvironments,
    () => null,
  );
  const [reported, setReported] = useState<{
    scene: EnvironmentScene | "executive";
    status: EnvironmentStatus;
  } | null>(null);
  const [status, setStatus] = useState<CanvasStatus>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const expiredOnce = useRef(false);
  const requestAccess = useRef(onAccessExpired);
  useEffect(() => {
    requestAccess.current = onAccessExpired;
  }, [onAccessExpired]);

  const handleStatus = useCallback((next: CanvasStatus) => {
    if (
      next.state === "error" &&
      next.kind === "expired" &&
      !expiredOnce.current
    ) {
      expiredOnce.current = true;
      setStatus({ state: "loading" });
      requestAccess.current?.();
      return;
    }
    if (next.state === "ready") expiredOnce.current = false;
    setStatus(next);
  }, []);

  const immersive = presentation === "interview";
  useEffect(() => {
    onReadyChange?.(
      webgl === true && !!access && !fallbackReason && status.state === "ready",
    );
  }, [webgl, access, fallbackReason, status.state, onReadyChange]);

  const canvasMounted =
    webgl === true &&
    !!access &&
    !fallbackReason &&
    (status.state === "loading" || status.state === "ready");
  const entering = executive?.entering,
    finish = executive?.finish;
  useEffect(() => {
    if (
      entering &&
      (environmentCapable === false ||
        webgl === false ||
        fallbackReason ||
        status.state === "error" ||
        status.state === "fallback")
    )
      finish?.();
  }, [
    entering,
    finish,
    environmentCapable,
    webgl,
    fallbackReason,
    status.state,
  ]);
  const scene = executive ? "executive" : environment;
  const sceneEnabled = !!scene && environmentCapable === true;
  const environmentStatus: EnvironmentStatus = !scene
    ? { state: "off" }
    : environmentCapable === null ||
        (webgl !== false && !access && !fallbackReason)
      ? { state: "loading", progress: 0 }
      : !sceneEnabled || !canvasMounted
        ? { state: "fallback", reason: "unsupported" }
        : reported?.scene === scene
          ? reported.status
          : { state: "loading", progress: 0 };
  const handleEnvironmentStatus = useCallback(
    (next: EnvironmentStatus) =>
      setReported(scene ? { scene, status: next } : null),
    [scene],
  );
  const environmentProgress =
    environmentStatus.state === "loading" ? environmentStatus.progress : null;
  const environmentReason =
    environmentStatus.state === "fallback" ? environmentStatus.reason : null;
  useEffect(() => {
    onEnvironmentStatusChange?.(
      environmentProgress !== null
        ? { state: "loading", progress: environmentProgress }
        : environmentReason !== null
          ? { state: "fallback", reason: environmentReason }
          : { state: environmentStatus.state === "ready" ? "ready" : "off" },
    );
  }, [
    environmentStatus.state,
    environmentProgress,
    environmentReason,
    onEnvironmentStatusChange,
  ]);

  const retry = () => {
    expiredOnce.current = false;
    setStatus({ state: "loading" });
    if (status.state === "error" && status.kind === "expired")
      requestAccess.current?.();
    else setAttempt((value) => value + 1);
  };

  const poster = posterSrc && (
    <Image
      src={posterSrc}
      alt=""
      fill
      unoptimized
      sizes="(min-width: 768px) 560px, 100vw"
      className="object-contain px-6 pt-6 pb-28"
    />
  );
  const fallback = (reason: string, canRetry: boolean) => (
    <FallbackCard
      label={label}
      reason={reason}
      onRetry={canRetry ? retry : undefined}
      immersive={immersive}
      poster={poster}
      retryLabel={copy.retry}
    />
  );

  return (
    <div
      data-environment={environmentStatus.state}
      className={cn(
        immersive
          ? "relative isolate h-full w-full overflow-hidden"
          : "relative isolate aspect-[3/4] w-full overflow-hidden rounded-2xl border sm:aspect-[4/3]",
        className,
      )}
    >
      <StudioBackdrop
        src={backgroundSrc}
        immersive={immersive}
        className={
          immersive
            ? atmosphere === "evening"
              ? "brightness-50 saturate-75"
              : atmosphere === "daylight"
                ? "brightness-110 saturate-50"
                : "brightness-90 saturate-75"
            : undefined
        }
      />
      {!access && fallbackReason ? (
        fallback(fallbackReason, false)
      ) : webgl === false ? (
        fallback(copy.unsupported, false)
      ) : status.state === "fallback" ? (
        fallback(copy.stopped, true)
      ) : status.state === "error" ? (
        fallback(copy[status.kind], true)
      ) : (
        <>
          {webgl && access && (
            <ViewerBoundary
              key={attempt + (executive ? "-executive" : "")}
              onFailure={() => {
                if (entering) finish?.();
                if (executive)
                  handleEnvironmentStatus({
                    state: "fallback",
                    reason: "error",
                  });
              }}
              fallback={fallback(copy.startup, true)}
            >
              <div
                role={keyboardLabel ? undefined : "img"}
                aria-label={keyboardLabel ? undefined : label}
                className="absolute inset-0 [&_canvas:focus-visible]:outline-2 [&_canvas:focus-visible]:-outline-offset-4 [&_canvas:focus-visible]:outline-ring"
              >
                <AvatarCanvas
                  executive={environmentCapable ? executive : undefined}
                  performance={performance}
                  onDirectorReady={onDirectorReady}
                  access={access}
                  resetSignal={immersive ? viewResetSignal : resetSignal}
                  presentation={presentation}
                  cameraView={cameraView}
                  atmosphere={atmosphere}
                  onStatus={handleStatus}
                  environment={sceneEnabled ? environment : undefined}
                  onEnvironmentStatus={handleEnvironmentStatus}
                  keyboardLabel={keyboardLabel}
                />
              </div>
            </ViewerBoundary>
          )}
          {status.state === "loading" && (
            <div
              role="status"
              className={cn(
                "absolute inset-0 flex items-center text-sm",
                immersive
                  ? "pointer-events-none justify-center bg-black/10 text-white drop-shadow-lg"
                  : poster
                    ? "justify-center p-3 text-muted-foreground"
                    : "justify-center bg-background/90 text-muted-foreground",
              )}
            >
              {poster}
              <div
                className={cn(
                  "relative flex items-center gap-3",
                  poster
                    ? "self-end rounded-lg bg-background/95 px-4 py-3"
                    : "flex-col",
                )}
              >
                <LoaderCircle
                  aria-hidden
                  className="size-5 animate-spin motion-reduce:animate-none"
                />
                {immersive ? "Preparing your interviewer…" : copy.loading}
              </div>
            </div>
          )}
          {status.state === "ready" && !immersive && (
            <Button
              type="button"
              variant="secondary"
              className="absolute right-3 bottom-3 h-11"
              onClick={() => setResetSignal((value) => value + 1)}
            >
              <RotateCcw aria-hidden /> {copy.reset}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function FallbackCard({
  label,
  reason,
  onRetry,
  immersive = false,
  poster,
  retryLabel,
}: {
  label: string;
  reason: string;
  onRetry?: () => void;
  immersive?: boolean;
  poster?: ReactNode;
  retryLabel: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center",
        immersive
          ? "bg-black/25 text-white max-lg:gap-2 max-lg:p-3"
          : poster
            ? "justify-end"
            : "bg-background/90",
      )}
    >
      {poster}
      {!poster && (
        <span
          aria-hidden
          className={cn(
            "flex size-14 items-center justify-center rounded-2xl border",
            immersive
              ? "border-white/20 bg-black/20 backdrop-blur-xl"
              : "bg-card",
          )}
        >
          {immersive ? (
            <span
              aria-hidden
              className="flex h-8 items-center gap-1 motion-safe:animate-pulse"
            >
              {[8, 16, 26, 16, 8].map((height, index) => (
                <span
                  key={index}
                  className="w-1 rounded-full bg-current"
                  style={{ height }}
                />
              ))}
            </span>
          ) : (
            <Box className="size-6 text-muted-foreground" strokeWidth={1.5} />
          )}
        </span>
      )}
      <div
        className={cn(
          "relative space-y-1",
          poster && "rounded-lg bg-background/95 px-4 py-2",
        )}
      >
        <p className="text-sm font-medium [overflow-wrap:anywhere]">{label}</p>
        <p
          className={cn(
            "max-w-xs text-sm",
            immersive ? "text-white/90" : "text-muted-foreground",
          )}
        >
          {reason}
        </p>
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          className={cn(
            "relative h-11",
            immersive &&
              "border-white/20 bg-black/30 text-white hover:bg-black/50 hover:text-white",
          )}
          onClick={onRetry}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

// Render or chunk-loading failures inside the 3D tree show the 2D card instead of breaking the page.
class ViewerBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onFailure?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  componentDidCatch() {
    this.props.onFailure?.();
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

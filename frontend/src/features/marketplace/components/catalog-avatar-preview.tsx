"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Box,
  Hand,
  Image as ImageIcon,
  LoaderCircle,
  MoveDiagonal,
  Speech,
  UserRound,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import {
  AvatarViewer,
  type AvatarModelSource,
} from "@/components/avatar-viewer/avatar-viewer";
import type {
  AvatarDirector,
  AvatarPerformance,
} from "@/components/avatar-viewer/avatar-director";
import { Button } from "@/components/ui/button";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  getCatalogModelPreview,
  marketplaceKeys,
  previewSrc,
} from "../api/marketplace";
import type { CatalogItem } from "../schemas/marketplace-schema";
import { ListingPreview } from "./marketplace-shared";

const poses = [
  { name: "greet", icon: Hand },
  { name: "nod", icon: UserRound },
  { name: "explain_hand", icon: Speech },
  { name: "lean_in", icon: MoveDiagonal },
] as const;
type Pose = (typeof poses)[number]["name"];
const performance: AvatarPerformance = { state: "idle" };

export function CatalogAvatarPreview({ item }: { item: CatalogItem }) {
  const preview = useTranslations("marketplace.preview3d");
  const [is3D, setIs3D] = useState(false);
  return (
    <div className="min-w-0 space-y-3">
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label={preview("label")}
      >
        <Button
          type="button"
          variant={is3D ? "outline" : "secondary"}
          className="min-h-11"
          aria-pressed={!is3D}
          onClick={() => setIs3D(false)}
        >
          <ImageIcon aria-hidden />
          {preview("photo")}
        </Button>
        <Button
          type="button"
          variant={is3D ? "secondary" : "outline"}
          className="min-h-11"
          aria-pressed={is3D}
          onClick={() => setIs3D(true)}
        >
          <Box aria-hidden />
          {preview("open")}
        </Button>
      </div>
      {is3D ? (
        <InteractivePreview item={item} />
      ) : (
        <ListingPreview path={item.preview_url} title={item.title} />
      )}
    </div>
  );
}

function InteractivePreview({ item }: { item: CatalogItem }) {
  const t = useTranslations("marketplace");
  const preview = useTranslations("marketplace.preview3d");
  const user = useSessionUser();
  const model = useQuery({
    queryKey: marketplaceKeys.preview(user.id, item.id),
    queryFn: ({ signal }) => getCatalogModelPreview(item.id, signal),
    retry: false,
    gcTime: 0,
  });
  const access = useMemo<AvatarModelSource | null>(
    () => (model.data ? { kind: "listing-preview", bytes: model.data } : null),
    [model.data],
  );
  const reducedMotion = useReducedMotion();
  const [director, setDirector] = useState<AvatarDirector | null>(null);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<Pose | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const request = useRef(0);

  async function play(name: Pose) {
    if (!director) return;
    const id = ++request.current;
    setPending(name);
    setAnnouncement("");
    try {
      const { sharedMotionLibrary } =
        await import("@/components/avatar-viewer/motions/motion-library");
      const animation = await sharedMotionLibrary().load(name);
      if (id !== request.current) return;
      const played = animation && director.previewGesture(name, animation);
      setAnnouncement(
        played
          ? preview("playing", { pose: preview(name) })
          : preview("motionError"),
      );
    } catch {
      if (id === request.current) setAnnouncement(preview("motionError"));
    } finally {
      if (id === request.current) setPending(null);
    }
  }

  if (!access) {
    return (
      <div className="space-y-3">
        <ListingPreview path={item.preview_url} title={item.title} />
        {model.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-muted-foreground">
              {preview("loadError")}
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void model.refetch()}
            >
              {t("retry")}
            </Button>
          </div>
        ) : (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <LoaderCircle
              aria-hidden
              className="size-4 motion-safe:animate-spin"
            />
            {preview("loading")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <AvatarViewer
        access={access}
        label={preview("viewerLabel", { name: item.title })}
        keyboardLabel={preview("keyboardLabel", { name: item.title })}
        performance={performance}
        onDirectorReady={setDirector}
        onReadyChange={setReady}
        posterSrc={previewSrc(item.preview_url) ?? undefined}
        className="aspect-square sm:aspect-square"
        previewCopy={{
          unsupported: preview("unsupported"),
          network: preview("loadError"),
          invalid: preview("loadError"),
          stopped: preview("loadError"),
          startup: preview("loadError"),
          loading: preview("loading"),
          reset: preview("reset"),
          retry: t("retry"),
        }}
      />
      {ready && (
        <p className="text-sm text-muted-foreground">{preview("orbitHint")}</p>
      )}
      {ready && (
        <section className="space-y-3 pt-2">
          <h2 className="text-sm font-semibold">{preview("poses")}</h2>
          <div className="grid grid-cols-2 gap-2">
            {poses.map(({ name, icon: Icon }) => (
              <Button
                key={name}
                type="button"
                variant="outline"
                className="min-h-11 min-w-0 justify-start whitespace-normal text-left"
                disabled={!director || !!reducedMotion}
                aria-busy={pending === name}
                onClick={() => void play(name)}
              >
                {pending === name ? (
                  <LoaderCircle
                    aria-hidden
                    className="motion-safe:animate-spin"
                  />
                ) : (
                  <Icon aria-hidden />
                )}
                {preview(name)}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground" role="status">
            {reducedMotion ? preview("reducedMotion") : announcement}
          </p>
        </section>
      )}
    </div>
  );
}

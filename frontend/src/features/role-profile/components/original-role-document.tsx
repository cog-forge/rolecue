"use client";

import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowUpRight, FileText, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { RoleProfile } from "../schemas/role-profile-schema";
import { getOriginalDocument } from "../api/requests";
import { useRoleError } from "../lib/use-role-error";

export function OriginalRoleDocument({ profile }: { profile: RoleProfile }) {
  const t = useTranslations("candidate.roleProfiles.original");
  const roleError = useRoleError();
  const tabRef = useRef<Window | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const open = useMutation({
    mutationFn: () => getOriginalDocument(profile.id),
    onSuccess: (url) => {
      const tab = tabRef.current;
      if (!tab || tab.closed) return;
      tab.opener = null;
      tab.location.replace(url);
    },
    onError: () => {
      tabRef.current?.close();
      tabRef.current = null;
    },
  });
  if (!profile.hasOriginalDocument) return null;
  return (
    <div className="rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <FileText
            className="mt-1 size-4 shrink-0 text-rolecue-brand"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{t("label")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("private")}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 px-3 py-2 whitespace-normal"
          disabled={open.isPending}
          onClick={() => {
            const tab = window.open("about:blank", "_blank");
            if (!tab) {
              setPopupBlocked(true);
              return;
            }
            setPopupBlocked(false);
            tabRef.current = tab;
            open.mutate();
          }}
        >
          {open.isPending ? (
            <LoaderCircle
              className="size-4 motion-safe:animate-spin"
              aria-hidden="true"
            />
          ) : (
            <ArrowUpRight className="size-4" aria-hidden="true" />
          )}
          {open.isPending ? t("opening") : t("open")}
        </Button>
      </div>
      {open.error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {roleError(open.error)}
        </p>
      )}
      {popupBlocked && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t("popupBlocked")}
        </p>
      )}
    </div>
  );
}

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
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="h-auto min-h-12 w-full cursor-pointer justify-between gap-2.5 rounded-2xl border bg-card px-5 py-3 text-sm font-medium whitespace-normal hover:bg-muted/50"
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
        <span className="flex min-w-0 items-center gap-2.5">
          <FileText
            className="size-4 shrink-0 text-rolecue-brand"
            aria-hidden="true"
          />
          <span className="truncate">
            {open.isPending ? t("opening") : t("open")}
          </span>
        </span>
        {open.isPending ? (
          <LoaderCircle
            className="size-4 shrink-0 text-muted-foreground motion-safe:animate-spin"
            aria-hidden="true"
          />
        ) : (
          <ArrowUpRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        )}
      </Button>
      {open.error && (
        <p role="alert" className="text-sm text-destructive">
          {roleError(open.error)}
        </p>
      )}
      {popupBlocked && (
        <p role="alert" className="text-sm text-destructive">
          {t("popupBlocked")}
        </p>
      )}
    </div>
  );
}

"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ExternalLink, Globe } from "lucide-react";
import {
  isHttpsProfileUrl,
  normalizeHttpsProfileUrlInput,
} from "@/features/profile/schemas/profile-schema";

export function WebsitePreview({ website }: { website: string }) {
  const t = useTranslations("auth.onboarding");
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const value = normalizeHttpsProfileUrlInput(website);
  const url = isHttpsProfileUrl(value) ? new URL(value) : null;
  const icon = url ? `${url.origin}/favicon.ico` : null;

  return (
    <aside
      aria-label={t("websitePreview")}
      className="rounded-xl border border-border bg-muted/30 p-4"
    >
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        <Globe className="size-4" aria-hidden="true" />
        {t("preview")}
      </div>
      {url ? (
        <a
          href={url.href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          {icon && failedImage !== icon ? (
            <Image
              unoptimized
              width={40}
              height={40}
              src={icon}
              alt=""
              referrerPolicy="no-referrer"
              className="size-10 shrink-0 rounded-lg border border-border bg-card object-contain"
              onError={() => setFailedImage(icon)}
            />
          ) : (
            <Globe
              className="size-10 shrink-0 rounded-lg border border-border bg-card p-2 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="wrap-anywhere text-sm font-semibold text-foreground">
              {url.hostname}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("openWebsite")}
            </p>
          </div>
          <ExternalLink
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </a>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("enterWebsite")}
        </p>
      )}
    </aside>
  );
}

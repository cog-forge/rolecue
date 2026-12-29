"use client";

import { useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { subjectTone } from "@/lib/tone";

// The CV the Candidate sent. The page reloads every 30 seconds with a newly signed link; the frame
// keeps the first one, so a PDF being read is not reloaded. The new-tab link always uses the latest.
// Render it with key={applicationId} so another Application starts a new frame.
export function MyCv({ url }: { url: string | null }) {
  const t = useTranslations("candidate.applications.detail.cv");
  const tCommon = useTranslations("common");
  const [frameUrl] = useState(url);
  return (
    <section className="space-y-4 rounded-3xl bg-card p-5 shadow-card ring-1 ring-border/70 sm:p-7">
      <SectionHeading
        icon={FileText}
        tone={subjectTone.application}
        title={t("title")}
        actions={
          url && (
            <Button asChild variant="outline" className="h-11 rounded-full">
              <a href={url} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" aria-hidden />
                {t("open")}
                <span className="sr-only">
                  {" "}
                  {tCommon("labels.opensInNewTab")}
                </span>
              </a>
            </Button>
          )
        }
      />
      {url ? (
        <iframe
          // #navpanes=0 keeps the PDF viewer's page thumbnails closed.
          src={`${(frameUrl ?? url).split("#")[0]}#navpanes=0`}
          title={t("frameTitle")}
          referrerPolicy="no-referrer"
          className="h-[60dvh] min-h-[24rem] w-full rounded-xl bg-muted"
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      )}
    </section>
  );
}

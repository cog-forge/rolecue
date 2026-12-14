"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Check, CircleAlert } from "lucide-react";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useBusinessSettings } from "../hooks/use-business-settings";
import type { SettingValues } from "../schemas/business-settings-schema";
import { BusinessSettingsForm } from "./business-settings-form";
import { BusinessSettingsStatus } from "./business-settings-status";

// Admin: the business numbers operations can change without a deploy (prices, interview sizes, session
// timeouts). Only Administrators reach it (the admin layout's role gate); the API refuses everyone else too.
export function BusinessSettings() {
  const t = useTranslations("admin.businessSettings");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const { query, save, denied, outcome, dismissOutcome } =
    useBusinessSettings();
  const settings = query.data;
  const feedback = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outcome) feedback.current?.focus();
  }, [outcome, settings?.version]);

  const submit = (values: SettingValues) => {
    if (!settings) return;
    save.mutate({ expectedVersion: settings.version, values });
  };
  // A conflict is explained by the banner (and the reload); only other failures get the form's own alert.
  const saveError =
    save.isError && outcome?.kind !== "conflict" && !denied
      ? errorMessage(save.error, t("feedback.saveFailed"))
      : null;

  return (
    <section className="@container mx-auto w-full min-w-0 max-w-6xl space-y-5">
      <header className="flex flex-col gap-3 @min-[52rem]:flex-row @min-[52rem]:items-end @min-[52rem]:justify-between @min-[52rem]:gap-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem] sm:leading-tight">
            {t("title")}
          </h1>
          <p className="max-w-[64ch] text-sm leading-relaxed text-muted-foreground">
            {t("description")}
          </p>
        </div>
        {settings && <BusinessSettingsStatus settings={settings} />}
      </header>

      {query.isPending ? (
        <div role="status" className="space-y-4">
          <div aria-hidden className="space-y-4">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-56 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
          </div>
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : denied ? (
        <ErrorState
          title={t("denied.title")}
          description={t("denied.description")}
        />
      ) : query.isError || !settings ? (
        <ErrorState
          title={t("loadFailed.title")}
          description={tCommon("messages.tryAgainLater")}
          onRetry={() => void query.refetch()}
          retryLabel={tCommon("actions.tryAgain")}
          isRetrying={query.isFetching}
        />
      ) : (
        <div className="space-y-5">
          {outcome && (
            <div
              ref={feedback}
              tabIndex={-1}
              role={outcome.kind === "conflict" ? "alert" : "status"}
              className={
                outcome.kind === "conflict"
                  ? "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2"
                  : "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--rolecue-cue-green)]/30 bg-[var(--rolecue-status-on-bg)]/50 px-4 py-2"
              }
            >
              <p className="flex min-w-0 flex-1 items-start gap-2 text-sm">
                {outcome.kind === "conflict" ? (
                  <CircleAlert
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                    aria-hidden
                  />
                ) : (
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-[color:var(--rolecue-cue-green)]"
                    aria-hidden
                  />
                )}
                <span>
                  {outcome.kind === "conflict"
                    ? t("feedback.conflict", { version: settings.version })
                    : t("feedback.saved", { version: outcome.version })}
                </span>
              </p>
              <Button
                type="button"
                variant="ghost"
                className="h-11 px-3"
                onClick={dismissOutcome}
              >
                {t("feedback.dismiss")}
              </Button>
            </div>
          )}
          <BusinessSettingsForm
            // A new version (saved here, or loaded after a conflict) starts a clean form.
            key={settings.version}
            settings={settings}
            saving={save.isPending}
            error={saveError}
            onSave={submit}
          />
        </div>
      )}
    </section>
  );
}

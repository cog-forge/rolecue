"use client";
import { useTranslations } from "next-intl";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldSummary } from "@/lib/forms/server-field-errors";

// A quiet line under the choices: saving, saved, or what failed with a retry. Always rendered so a
// screen reader hears the change without the layout jumping.
export function SaveStatus({
  state,
  error,
  onRetry,
}: {
  state: "idle" | "saving" | "saved" | "error";
  // The failed save: when the API names the refused choice, the line says which one and why.
  error?: unknown;
  onRetry: () => void;
}) {
  const t = useTranslations("candidate.setup.saveStatus");
  const errorsT = useTranslations("errors");
  const refused = state === "error" ? fieldSummary(errorsT, error) : "";
  return (
    <div
      className={
        state === "saving" || state === "error"
          ? "flex min-h-11 flex-wrap items-center gap-2 text-sm text-muted-foreground"
          : "flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
      }
    >
      <span role="status" className="inline-flex items-center gap-1.5">
        {state === "saving" && (
          <>
            <LoaderCircle
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none"
            />
            {t("saving")}
          </>
        )}
        {state === "saved" && <span className="sr-only">{t("saved")}</span>}
      </span>
      {state === "error" && (
        <>
          <span
            role="alert"
            className="inline-flex items-center gap-1.5 text-destructive"
          >
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            {refused || t("failed")}
          </span>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onRetry}
          >
            {t("retry")}
          </Button>
        </>
      )}
    </div>
  );
}

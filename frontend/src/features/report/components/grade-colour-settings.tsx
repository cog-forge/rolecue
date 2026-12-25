"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { LoaderCircle, Plus, RotateCcw, Trash2 } from "lucide-react";
import { HexColorInput, HexColorPicker } from "react-colorful";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  getGradeBands,
  gradeBandKeys,
  resetGradeBands,
  saveGradeBands,
} from "../api/grade-bands";
import {
  addGradeBand,
  gradeBandProblem,
  MAX_GRADE_BANDS,
  type GradeBand,
} from "../utils/grade-bands";

const NEW_COLOUR = "#2563eb";

/** The Recruiter's card on Settings: any number of grade ranges, each with its own colour and name. */
export function GradeColourSettings() {
  const user = useSessionUser();
  if (user.role !== "recruiter") return null;
  return <GradeColourCard userId={user.id} />;
}

function GradeColourCard({ userId }: { userId: string }) {
  const t = useTranslations("candidate.report.gradeColours");
  const query = useQuery({
    queryKey: gradeBandKeys.mine(userId),
    queryFn: ({ signal }) => getGradeBands(signal),
    retry: false,
  });
  return (
    <section
      id="grade-colours"
      aria-labelledby="grade-colours-title"
      className="scroll-mt-24 space-y-4 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5 sm:p-6"
    >
      <div className="space-y-1">
        <h2
          id="grade-colours-title"
          className="text-xl leading-tight font-bold"
        >
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      {query.isPending ? (
        <div role="status" className="space-y-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-10 rounded-lg" />
          ))}
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : query.isError ? (
        <ErrorState
          variant="compact"
          title={t("loadFailed")}
          description=""
          onRetry={() => void query.refetch()}
          retryLabel={t("retry")}
          isRetrying={query.isFetching}
        />
      ) : (
        <GradeBandEditor
          key={JSON.stringify(query.data.bands)}
          userId={userId}
          saved={query.data.bands}
          isDefault={query.data.is_default}
        />
      )}
    </section>
  );
}

function GradeBandEditor({
  userId,
  saved,
  isDefault,
}: {
  userId: string;
  saved: GradeBand[];
  isDefault: boolean;
}) {
  const t = useTranslations("candidate.report.gradeColours");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [bands, setBands] = useState(saved);
  const problem = gradeBandProblem(bands);
  const changed = JSON.stringify(bands) !== JSON.stringify(saved);

  const done = (data: { bands: GradeBand[]; is_default: boolean }) => {
    cache.setQueryData(gradeBandKeys.mine(userId), data);
    setBands(data.bands);
    gooeyToast.success(t("savedToast"));
  };
  const save = useMutation({
    mutationFn: () => saveGradeBands(bands),
    onSuccess: done,
    onError: (error) => gooeyToast.error(errorMessage(error)),
  });
  const reset = useMutation({
    mutationFn: resetGradeBands,
    onSuccess: done,
    onError: (error) => gooeyToast.error(errorMessage(error)),
  });
  const busy = save.isPending || reset.isPending;
  const change = (at: number, patch: Partial<GradeBand>) =>
    setBands((all) =>
      all.map((band, i) => (i === at ? { ...band, ...patch } : band)),
    );
  const added = addGradeBand(bands, NEW_COLOUR);

  return (
    <form
      noValidate
      aria-label={t("title")}
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem && !busy) save.mutate();
      }}
    >
      {/* The whole scale at a glance. */}
      <div
        aria-hidden
        className="flex h-3 overflow-hidden rounded-full bg-muted"
      >
        {problem === null &&
          bands.map((band, i) => (
            <span
              key={i}
              style={{
                width: `${band.up_to - (i === 0 ? 0 : bands[i - 1].up_to)}%`,
                backgroundColor: band.color,
              }}
            />
          ))}
      </div>
      <ul className="space-y-2">
        {bands.map((band, i) => {
          const last = i === bands.length - 1;
          const n = i + 1;
          return (
            <li
              key={i}
              className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-2"
            >
              <span className="w-24 text-sm text-muted-foreground tabular-nums">
                {i === 0
                  ? t("fromZero")
                  : t("above", { from: bands[i - 1].up_to })}
              </span>
              <label className="flex items-center gap-1.5 text-sm">
                {t("upTo")}
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  step={1}
                  aria-label={t("upToAria", { n })}
                  className="w-20 tabular-nums"
                  value={Number.isNaN(band.up_to) ? "" : band.up_to}
                  // The last range always ends at 100, so every grade has a colour.
                  disabled={last || busy}
                  onChange={(event) =>
                    change(i, {
                      up_to:
                        event.target.value === ""
                          ? Number.NaN
                          : Number(event.target.value),
                    })
                  }
                />
                %
              </label>
              <ColourPicker
                label={t("colourAria", { n })}
                value={band.color}
                disabled={busy}
                onChange={(color) => change(i, { color })}
              />
              <Input
                aria-label={t("nameAria", { n })}
                placeholder={t("namePlaceholder")}
                maxLength={30}
                className="min-w-32 flex-1"
                value={band.label}
                disabled={busy}
                onChange={(event) => change(i, { label: event.target.value })}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 cursor-pointer gap-1.5 border-tone-rose/25 bg-tone-rose-soft font-semibold text-tone-rose hover:bg-tone-rose hover:text-background disabled:cursor-not-allowed"
                disabled={bands.length === 1 || busy}
                aria-label={t("removeAria", { n })}
                onClick={() =>
                  setBands((all) => {
                    const next = all.filter((_, at) => at !== i);
                    // Removing the top range stretches the one below it to 100.
                    next[next.length - 1] = {
                      ...next[next.length - 1],
                      up_to: 100,
                    };
                    return next;
                  })
                }
              >
                <Trash2 className="size-4" aria-hidden />
                {t("remove")}
              </Button>
            </li>
          );
        })}
      </ul>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {t(`problem.${problem}`)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="cursor-pointer gap-1.5 border-transparent bg-brand-secondary font-semibold text-brand-secondary-foreground"
          disabled={!added || bands.length >= MAX_GRADE_BANDS || busy}
          onClick={() => added && setBands(added)}
        >
          <Plus className="size-4" aria-hidden />
          {t("add")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="ml-auto cursor-pointer gap-1.5"
          disabled={isDefault || busy}
          onClick={() => reset.mutate()}
        >
          <RotateCcw className="size-4" aria-hidden />
          {t("reset")}
        </Button>
        <Button
          type="submit"
          className="cursor-pointer bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
          disabled={!changed || problem !== null || busy}
          aria-busy={save.isPending}
        >
          {save.isPending && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          )}
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

function ColourPicker({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (color: string) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          className="flex h-9 w-32 cursor-pointer items-center gap-2 rounded-md border bg-card px-2 shadow-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed"
        >
          <span
            aria-hidden
            className="size-5 rounded-full ring-1 ring-black/10 ring-inset dark:ring-white/20"
            style={{ backgroundColor: value }}
          />
          <span className="font-mono text-xs uppercase">{value}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 space-y-3 p-3">
        <HexColorPicker
          color={value}
          onChange={(color) => onChange(color.toLowerCase())}
          className="!w-full"
        />
        <HexColorInput
          prefixed
          color={value}
          onChange={(color) => onChange(color.toLowerCase())}
          aria-label={label}
          className="h-8 w-full rounded-md border bg-card px-2 font-mono text-sm uppercase focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        />
      </PopoverContent>
    </Popover>
  );
}

"use client";

import { useTranslations } from "next-intl";
import { CircleAlert, Info } from "lucide-react";
import {
  Tooltip,
  TooltipProvider,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  settingUnits,
  type FieldError,
  type SettingBound,
  type SettingKey,
  type WarnedSettingKey,
} from "../schemas/business-settings-schema";

// A hue per group, so a setting's group is recognised from its colour before its label is read.
const GROUP_HUE: Record<string, string> = {
  prices: "bg-tone-sun-soft text-tone-sun", // gate-ignore: semantic group hue (UI-RULES §1b)
  interview: "bg-tone-lilac-soft text-tone-lilac", // gate-ignore: semantic group hue (UI-RULES §1b)
  lifecycle: "bg-tone-sky-soft text-tone-sky", // gate-ignore: semantic group hue (UI-RULES §1b)
  quotas: "bg-tone-mint-soft text-tone-mint", // gate-ignore: semantic group hue (UI-RULES §1b)
};

// One number: its label and what it does, the input with its unit, the default and the allowed range, and the
// warning that goes with it when it has side effects.
export function SettingField({
  name,
  value,
  defaultValue,
  bound,
  changed,
  error,
  disabled,
  warningKey,
  groupId,
  onChange,
}: {
  name: SettingKey;
  value: string;
  defaultValue: number;
  bound: SettingBound | undefined;
  changed: boolean;
  error: FieldError | undefined;
  disabled: boolean;
  warningKey: WarnedSettingKey | null;
  groupId?: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("admin.businessSettings");
  const inputId = `setting-${name}`;
  const helpId = `${inputId}-help`;
  const unitId = `${inputId}-unit`;
  const rangeId = `${inputId}-range`;
  const errorId = `${inputId}-error`;
  const count = /^\d+$/.test(value.trim()) ? Number(value) : 0;
  const formatThousands =
    settingUnits[name] === "coins" || settingUnits[name] === "count";
  const displayValue =
    formatThousands && /^\d+$/.test(value.trim())
      ? Number(value.trim()).toLocaleString("en-US")
      : value;
  return (
    <div className="grid gap-3 py-4 @min-[35rem]/section:grid-cols-[minmax(0,1fr)_12rem] @min-[35rem]/section:gap-6 @min-[45rem]/section:grid-cols-[minmax(0,1fr)_14rem]">
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-2">
          {changed && (
            <span
              aria-hidden
              className={`size-2.5 shrink-0 rounded-full ${(GROUP_HUE[groupId ?? ""] ?? "bg-workspace-accent").split(" ")[0].replace("/15", "")}`}
            />
          )}
          <Label
            htmlFor={inputId}
            className="text-sm leading-snug font-semibold"
          >
            {t(`fields.${name}.label`)}
          </Label>
          {/* The explanation lives in a hover tooltip; the text below stays for screen readers. */}
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t(`fields.${name}.label`)}
                  className="grid size-5 shrink-0 cursor-help place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Info className="size-4" aria-hidden />
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                className="max-w-xs text-xs leading-relaxed"
              >
                <p>{t(`fields.${name}.help`)}</p>
                {warningKey && (
                  <p className="mt-1.5 text-tone-sun">
                    {t(`fields.${warningKey}.warning`)}
                  </p>
                )}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <p id={helpId} className="sr-only">
          {t(`fields.${name}.help`)}
        </p>
        {warningKey && (
          <p className="sr-only">{t(`fields.${warningKey}.warning`)}</p>
        )}
      </div>
      <div className="min-w-0 space-y-1.5">
        <div
          className={cn(
            "flex items-center rounded-lg border border-muted-foreground/75 bg-card focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/50",
            error && "border-destructive",
            changed && !error && "border-workspace-accent",
            disabled && "border-input bg-muted",
          )}
        >
          <Input
            id={inputId}
            inputMode="numeric"
            autoComplete="off"
            value={value}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${helpId} ${unitId} ${rangeId}${error ? ` ${errorId}` : ""}`}
            onChange={(event) =>
              onChange(
                formatThousands
                  ? event.target.value.replace(/,/g, "")
                  : event.target.value,
              )
            }
            className="h-11 scroll-mt-32 border-0 bg-transparent px-3 font-semibold tabular-nums focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent dark:aria-invalid:ring-0"
          />
          <span
            id={unitId}
            className="shrink-0 pr-3 text-xs text-muted-foreground"
          >
            {t(`units.${settingUnits[name]}`, { count })}
          </span>
        </div>
        <p
          id={rangeId}
          className="flex flex-col gap-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
        >
          <span>{t("field.default", { value: defaultValue })}</span>
          {bound && (
            <span>{t("field.range", { min: bound.min, max: bound.max })}</span>
          )}
          {changed && (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-workspace-accent"
              />
              {t("field.changed")}
            </span>
          )}
        </p>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="flex items-start gap-1.5 text-xs text-destructive"
          >
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t(`errors.${error.code}`, {
              min: error.min ?? 0,
              max: error.max ?? 0,
            })}
          </p>
        )}
      </div>
    </div>
  );
}

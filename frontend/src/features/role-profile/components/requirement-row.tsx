"use client";

import { memo } from "react";
import { Controller, useWatch, type UseFormReturn } from "react-hook-form";
import { ChevronDown, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { isCustomTarget, isKnownTarget } from "../lib/targets";
import { proficiencyLevels } from "../schemas/role-profile-schema";
import type { RoleReview } from "../schemas/role-review-schema";
import { proficiencyLabel, requirementLabel } from "../lib/labels";
import { cn } from "@/lib/utils";
import { RequirementDetails } from "./requirement-details";

// Memoised: looking at one row must not draw the other two hundred again.
export const RequirementRow = memo(function RequirementRow({
  form,
  index,
  disabled,
  active,
  onRemove,
  onActivate,
  onShowInSource,
}: {
  form: UseFormReturn<RoleReview>;
  index: number;
  disabled: boolean;
  /** The row being looked at; its place in the job description is marked. */
  active: boolean;
  onRemove: (index: number) => void;
  onActivate: (index: number) => void;
  onShowInSource?: (index: number) => void;
}) {
  const t = useTranslations("candidate.roleProfiles.requirement");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const item = useWatch({
    control: form.control,
    name: `requirements.${index}`,
  });
  const errors = form.formState.errors.requirements?.[index];
  const prefix = `requirement-${index}`;
  const knownTarget = isKnownTarget(item.target);
  const customTarget = isCustomTarget(item);
  return (
    <fieldset
      onPointerEnter={() => onActivate(index)}
      onFocusCapture={() => onActivate(index)}
      data-active={active || undefined}
      className={cn(
        "min-w-0 border-t px-3 py-2.5 transition-colors duration-(--duration-quick) motion-reduce:transition-none sm:px-4",
        active && "bg-accent",
      )}
    >
      <legend className="sr-only">{t("legend", { number: index + 1 })}</legend>
      <Accordion type="single" collapsible>
        <AccordionItem
          value="details"
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-2 @lg/requirements:grid-cols-[minmax(0,1fr)_minmax(8rem,11rem)_auto_2.75rem] [&>[data-slot=accordion-content]]:col-span-full"
        >
          <div className="col-span-full min-w-0 py-1 @lg/requirements:col-span-1">
            <label htmlFor={`${prefix}-name`} className="sr-only">
              {t("nameLabel", { number: String(index + 1).padStart(2, "0") })}
            </label>
            <Input
              id={`${prefix}-name`}
              {...form.register(`requirements.${index}.name`)}
              placeholder={t("namePlaceholder")}
              className="h-9 w-full min-w-0 rounded-lg border-transparent px-2 text-base font-semibold shadow-none hover:border-input hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-1 aria-invalid:border-destructive aria-invalid:ring-1 dark:bg-transparent"
              aria-invalid={Boolean(errors?.name)}
              aria-describedby={`${prefix}-error`}
            />
            <p
              title={requirementLabel(labels, item)}
              className="mt-1 truncate px-2 text-xs text-muted-foreground"
            >
              {requirementLabel(labels, item)}
            </p>
          </div>
          <div className="min-w-0">
            <label htmlFor={`${prefix}-target`} className="sr-only">
              {t("proficiencyLabel", { number: index + 1 })}
            </label>
            <Controller
              control={form.control}
              name={`requirements.${index}.target`}
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  disabled={disabled}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger
                    id={`${prefix}-target`}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    title={customTarget ? item.target : undefined}
                    className="w-full rounded-xl bg-muted/40 px-3 data-[size=default]:h-11"
                    aria-invalid={Boolean(errors?.target)}
                    aria-describedby={`${prefix}-error`}
                  >
                    <SelectValue placeholder={t("proficiencyPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    {proficiencyLevels.map((value) => (
                      <SelectItem key={value} value={value}>
                        {proficiencyLabel(labels, value)}
                      </SelectItem>
                    ))}
                    {item.target && !knownTarget && (
                      <SelectItem value={item.target}>
                        {customTarget
                          ? item.target
                          : proficiencyLabel(labels, "Unspecified")}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <AccordionTrigger
            disabled={disabled}
            aria-label={t("detailsLabel", { number: index + 1 })}
            showIndicator={false}
            className="min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground hover:no-underline aria-expanded:bg-rolecue-brand/8 aria-expanded:text-rolecue-brand motion-reduce:transition-none"
          >
            {t("details")}
            <ChevronDown
              className="size-3.5 shrink-0 motion-safe:transition-transform group-aria-expanded/accordion-trigger:rotate-180"
              aria-hidden="true"
            />
          </AccordionTrigger>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
            aria-label={t("remove", { number: index + 1 })}
            title={t("remove", { number: index + 1 })}
            disabled={disabled}
            onClick={() => onRemove(index)}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
          <AccordionContent className="mb-1 space-y-4 rounded-xl bg-muted/40 p-3 sm:p-4">
            <RequirementDetails
              form={form}
              index={index}
              disabled={disabled}
              customTarget={customTarget}
            />
            {item.evidenceText && (
              <blockquote className="rounded-lg bg-card px-3 py-2 leading-relaxed wrap-anywhere text-muted-foreground">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium">{t("fromJd")}</span>
                  {onShowInSource && (
                    <button
                      type="button"
                      onClick={() => onShowInSource(index)}
                      className="cursor-pointer rounded text-xs font-medium text-brand-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("showInSource")}
                    </button>
                  )}
                </div>
                “{item.evidenceText}”
              </blockquote>
            )}
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {(errors?.name || errors?.target || errors?.category) && (
        <p
          id={`${prefix}-error`}
          role="alert"
          className="mt-2 px-2 text-xs text-destructive"
        >
          {errors.name?.message ??
            errors.target?.message ??
            errors.category?.message}
        </p>
      )}
    </fieldset>
  );
});

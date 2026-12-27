"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import { useTranslations } from "next-intl";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  Check,
  CircleDot,
  LoaderCircle,
  Plus,
  Save,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { RoleProfile } from "../schemas/role-profile-schema";
import {
  createReviewSchema,
  type RoleReview,
} from "../schemas/role-review-schema";
import { seniorityLabel } from "../lib/labels";
import { useRoleError } from "../lib/use-role-error";
import { useFieldMessages } from "@/lib/i18n/use-api-error-message";
import {
  allFieldsShown,
  applyFieldMessages,
  defaultFieldName,
  type ServerFieldIssue,
} from "@/lib/forms/server-field-errors";
import { FocusChoices } from "./focus-choices";
import { RequirementRow } from "./requirement-row";
import { RoleSourcePane } from "./role-source-pane";

// Fields of the review the form shows: the API names them like the form, a requirement row by its index.
const reviewFields = new Set(["title", "seniorityLevel", "refinementNote"]);
const rowFields = new Set(["name", "target", "category"]);

function reviewFieldName(issue: ServerFieldIssue) {
  const name = defaultFieldName(issue);
  if (reviewFields.has(name)) return name;
  const [list, index, property] = name.split(".");
  return list === "requirements" && index && rowFields.has(property ?? "")
    ? name
    : null;
}

export function RoleReviewForm({
  profile,
  busy,
  sourceRef,
  onSave,
  onConfirm,
}: {
  profile: RoleProfile;
  busy: boolean;
  /** Lets the first step of the bar bring the job description back into view. */
  sourceRef?: Ref<HTMLDivElement>;
  onSave: (review: RoleReview) => Promise<RoleProfile>;
  onConfirm: (review: RoleReview) => Promise<RoleProfile>;
}) {
  const t = useTranslations("candidate.roleProfiles");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const roleError = useRoleError();
  const fieldMessages = useFieldMessages();
  const reviewSchema = useMemo(
    () => createReviewSchema((key, values) => t(`validation.${key}`, values)),
    [t],
  );
  const form = useForm<RoleReview>({
    resolver: zodResolver(reviewSchema),
    defaultValues: {
      title: profile.title,
      seniorityLevel: profile.seniorityLevel,
      requirements: profile.requirements,
      refinementNote: profile.refinementNote,
    },
  });
  const rows = useFieldArray({ control: form.control, name: "requirements" });
  const note = useWatch({ control: form.control, name: "refinementNote" });
  const requirements = useWatch({
    control: form.control,
    name: "requirements",
  });
  const [active, setActive] = useState<number | null>(null);
  const { remove } = rows;
  const removeRow = useCallback(
    (index: number) => {
      remove(index);
      setActive(null);
    },
    [remove],
  );
  const pick = useCallback((index: number) => {
    setActive(index);
    const name = document.getElementById(`requirement-${index}-name`);
    name?.scrollIntoView({ block: "center" });
    name?.focus({ preventScroll: true });
  }, []);
  const lock = useRef(false);
  const [saving, setSaving] = useState(false);
  const submit = async (values: RoleReview, confirming: boolean) => {
    if (lock.current) return;
    if (confirming && !values.seniorityLevel) {
      form.setError(
        "seniorityLevel",
        { message: t("review.seniorityRequired") },
        { shouldFocus: true },
      );
      return;
    }
    lock.current = true;
    setSaving(!confirming);
    form.clearErrors("root");
    try {
      const saved = await (confirming ? onConfirm(values) : onSave(values));
      form.reset({
        title: saved.title,
        seniorityLevel: saved.seniorityLevel,
        requirements: saved.requirements,
        refinementNote: saved.refinementNote,
      });
    } catch (error) {
      // A refused field shows under its own input; anything this form cannot place keeps the banner.
      const placed = fieldMessages(error, { name: reviewFieldName });
      applyFieldMessages(form.setError, placed);
      if (!allFieldsShown(error, placed))
        form.setError("root", { message: roleError(error) });
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  const disabled = busy || form.formState.isSubmitting;
  const submitError = form.formState.errors.root?.message;
  const submitErrorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!disabled && submitError) submitErrorRef.current?.focus();
  }, [disabled, submitError]);
  return (
    <form
      onSubmit={(event) =>
        void form.handleSubmit((values) => submit(values, false))(event)
      }
      className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]"
    >
      <div
        ref={sourceRef}
        className="min-w-0 scroll-mt-20 lg:sticky lg:top-header-6"
      >
        <RoleSourcePane
          profile={profile}
          requirements={requirements}
          active={active}
          onPick={pick}
          className="h-80 lg:h-[calc(100dvh-var(--workspace-header-height,0px)-3rem)] lg:max-h-[60rem]"
        />
      </div>
      <div className="min-w-0 space-y-5">
        <fieldset disabled={disabled} className="min-w-0 space-y-5">
          <legend className="sr-only">{t("review.legend")}</legend>
          <div className="grid gap-4 rounded-3xl bg-card shadow-card ring-1 ring-border/70 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(9rem,1fr)] sm:p-5">
            <div className="space-y-2">
              <label htmlFor="role-title" className="text-sm font-semibold">
                {t("review.roleTitle")}
              </label>
              <Input
                id="role-title"
                className="h-11 rounded-xl bg-muted/30 px-3 font-medium"
                {...form.register("title")}
                aria-invalid={Boolean(form.formState.errors.title)}
                aria-describedby="role-title-error"
              />
              <p
                id="role-title-error"
                role={form.formState.errors.title ? "alert" : undefined}
                className="text-xs text-destructive"
              >
                {form.formState.errors.title?.message}
              </p>
            </div>
            <div className="space-y-2">
              <label htmlFor="role-seniority" className="text-sm font-semibold">
                {t("review.seniority")}
              </label>
              <Controller
                control={form.control}
                name="seniorityLevel"
                render={({ field }) => (
                  <Select
                    value={field.value ?? "unspecified"}
                    disabled={disabled}
                    onValueChange={(value) =>
                      field.onChange(value === "unspecified" ? null : value)
                    }
                  >
                    <SelectTrigger
                      id="role-seniority"
                      ref={field.ref}
                      onBlur={field.onBlur}
                      className="w-full rounded-xl bg-muted/30 px-3 data-[size=default]:h-11"
                      aria-invalid={Boolean(
                        form.formState.errors.seniorityLevel,
                      )}
                      aria-describedby="role-seniority-error"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper" align="start">
                      <SelectItem value="unspecified">
                        {t("review.chooseLevel")}
                      </SelectItem>
                      {(
                        ["intern", "junior", "mid", "senior", "lead"] as const
                      ).map((level) => (
                        <SelectItem key={level} value={level}>
                          {seniorityLabel(labels, level)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p
                id="role-seniority-error"
                role={
                  form.formState.errors.seniorityLevel ? "alert" : undefined
                }
                className="text-xs text-destructive"
              >
                {form.formState.errors.seniorityLevel?.message}
              </p>
            </div>
          </div>
          <section className="@container/requirements rounded-3xl bg-card shadow-card ring-1 ring-border/70">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
              <div className="min-w-0 flex-[1_1_15rem] space-y-1">
                <h2 className="flex flex-wrap items-center gap-2 text-xl leading-tight font-bold">
                  {t("review.requirementsTitle")}
                  <span className="min-w-6 rounded-full bg-rolecue-brand/9 px-1.5 text-center text-xs leading-6 font-semibold text-rolecue-brand tabular-nums">
                    {rows.fields.length}
                  </span>
                </h2>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 border-rolecue-brand/20 bg-rolecue-brand/5 px-3 py-2 whitespace-normal text-rolecue-brand hover:border-rolecue-brand/40 hover:bg-rolecue-brand/10 hover:text-rolecue-brand dark:border-rolecue-brand/20 dark:bg-rolecue-brand/5 dark:hover:bg-rolecue-brand/10"
                  disabled={rows.fields.length >= 200}
                  aria-describedby={
                    rows.fields.length >= 200
                      ? "max-requirements-hint"
                      : undefined
                  }
                  onClick={() =>
                    rows.append({
                      name: "",
                      target: "Unspecified",
                      kind: "skill",
                      category: "other",
                      type: null,
                      evidenceText: null,
                    })
                  }
                >
                  <Plus className="size-4" aria-hidden="true" />{" "}
                  {t("review.addRequirement")}
                </Button>
                {rows.fields.length >= 200 && (
                  <p
                    id="max-requirements-hint"
                    className="text-xs text-muted-foreground"
                  >
                    {t("review.maxRequirements")}
                  </p>
                )}
              </div>
            </div>
            {rows.fields.map((field, index) => (
              <RequirementRow
                key={field.id}
                form={form}
                index={index}
                disabled={disabled}
                active={active === index}
                onRemove={removeRow}
                onActivate={setActive}
              />
            ))}
            {form.formState.errors.requirements?.root?.message && (
              <p
                role="alert"
                className="px-4 pb-4 text-sm text-destructive sm:px-5"
              >
                {form.formState.errors.requirements.root.message}
              </p>
            )}
            {form.formState.errors.requirements?.message && (
              <p
                role="alert"
                className="px-4 pb-4 text-sm text-destructive sm:px-5"
              >
                {form.formState.errors.requirements.message}
              </p>
            )}
          </section>
          <div className="space-y-3 rounded-3xl bg-card shadow-card ring-1 ring-border/70 p-4 sm:p-5">
            <label
              htmlFor="refinement-note"
              className="font-semibold tracking-tight"
            >
              {t("review.noteLabel")}
            </label>
            <p
              id="refinement-help"
              className="text-sm leading-relaxed text-muted-foreground"
            >
              {t("review.noteHelp")}
            </p>
            <FocusChoices
              names={requirements.map((item) => item.name.trim())}
              note={note}
              onChange={(next) =>
                form.setValue("refinementNote", next, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            />
            <Textarea
              id="refinement-note"
              {...form.register("refinementNote")}
              rows={3}
              className="min-h-20 rounded-xl bg-muted/30 px-3 py-2.5"
              placeholder={t("review.notePlaceholder")}
              aria-invalid={Boolean(form.formState.errors.refinementNote)}
              aria-describedby="refinement-help refinement-error"
            />
            <div className="flex flex-wrap justify-between gap-3 text-xs text-muted-foreground">
              <p
                id="refinement-error"
                role={
                  form.formState.errors.refinementNote ? "alert" : undefined
                }
                className="text-destructive"
              >
                {form.formState.errors.refinementNote?.message}
              </p>
              <span className="tabular-nums">
                {t("review.noteCounter", { count: String([...note].length) })}
              </span>
            </div>
          </div>
        </fieldset>
        {submitError && (
          <p
            ref={submitErrorRef}
            role="alert"
            tabIndex={-1}
            className="flex items-start gap-2.5 rounded-xl bg-tone-rose-soft p-4 text-sm text-destructive outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TriangleAlert
              className="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{submitError}</span>
          </p>
        )}
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-card p-3 pl-5 shadow-lg shadow-brand-deep/10 ring-1 ring-border">
          <p
            role="status"
            className="flex items-center gap-2 text-sm font-medium"
          >
            {saving ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 shrink-0 text-rolecue-brand motion-safe:animate-spin"
              />
            ) : form.formState.isDirty ? (
              <CircleDot
                aria-hidden="true"
                className="size-4 shrink-0 text-tone-sun"
              />
            ) : (
              <Check
                aria-hidden="true"
                className="size-4 shrink-0 text-(--rolecue-cue-green)"
              />
            )}
            {saving
              ? t("review.status.saving")
              : form.formState.isDirty
                ? t("review.status.unsaved")
                : t("review.status.saved")}
          </p>
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:flex-1">
            <Button
              type="submit"
              variant="ghost"
              disabled={disabled}
              className="h-11 px-4"
            >
              <Save className="size-4" aria-hidden="true" />
              {t("review.save")}
            </Button>
            <Button
              type="button"
              disabled={disabled}
              className="h-11 gap-2 px-5"
              onClick={() =>
                void form.handleSubmit((values) => submit(values, true))()
              }
            >
              {t("review.confirm")}
              <ArrowRight
                className="motion-safe:transition-transform motion-safe:group-hover/button:translate-x-0.5"
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

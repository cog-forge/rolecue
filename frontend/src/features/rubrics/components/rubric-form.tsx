"use client";

import { useRef, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import {
  Trash2,
  CircleAlert,
  ArrowLeft,
  Save,
  FileText,
  ListChecks,
  Gauge,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  Field,
  FieldSet,
  FieldLabel,
  FieldDescription,
  FieldError,
} from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { MorphButton } from "@/components/ui/morph-button";
import { QuestionTypeCombobox } from "./question-type-combobox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes-guard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createRubricFormSchema,
  emptyCriterion,
  type Rubric,
  type RubricValues,
} from "../schemas/rubric-schema";

// One hue per criterion, so a long list of criteria is easy to tell apart. Words and numbers carry the meaning;
// colour only helps the eye.
// gate-ignore: semantic panel hues (UI-RULES §1b)
const HUES = [
  {
    bar: "border-t-sky-500",
    chip: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  {
    bar: "border-t-violet-500",
    chip: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  },
  {
    bar: "border-t-emerald-500",
    chip: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  {
    bar: "border-t-amber-500",
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  {
    bar: "border-t-rose-500",
    chip: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  {
    bar: "border-t-cyan-500",
    chip: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  },
] as const;

export function RubricForm({
  rubric,
  metrics,
  defaultQuestionType,
  pending,
  error,
  conflict,
  onSave,
  onClose,
  onReload,
  onReapply,
}: {
  rubric: Rubric | null;
  metrics: { id: string; name: string }[];
  /** First question type offered for a new guide; defaults to concept_explanation. */
  defaultQuestionType?: string;
  pending: boolean;
  error: string | null;
  conflict: boolean;
  onSave: (values: RubricValues, updatedAt?: string) => void;
  onClose: () => void;
  onReload: () => void;
  onReapply: () => void;
}) {
  const t = useTranslations("admin.rubrics");
  const form = useForm<RubricValues>({
    resolver: zodResolver(
      createRubricFormSchema(
        t("required"),
        t("invalid"),
        metrics.map((m) => m.id),
      ),
    ),
    defaultValues: rubric
      ? {
          name: rubric.name,
          description: rubric.description,
          question_type: rubric.question_type,
          criteria:
            rubric.criteria?.map((c) => ({
              id: c.id,
              name: c.name,
              metric_id: c.metric_id,
              max_points: c.max_points,
              scoring_guide: c.scoring_guide,
            })) ?? [],
        }
      : {
          name: "",
          description: "",
          question_type: defaultQuestionType ?? "concept_explanation",
          criteria: [emptyCriterion()],
        },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "criteria",
    keyName: "fieldKey",
  });
  const criteria = useWatch({ control: form.control, name: "criteria" });
  // The draft must keep the revision it was loaded from until an explicit reload.
  const [loadedUpdatedAt] = useState(rubric?.updated_at);
  const dirty = form.formState.isDirty;
  const summary = useRef<HTMLDivElement>(null);
  const readOnly = Boolean(rubric && (!rubric.can_manage || rubric.locked));
  const guard = useUnsavedChangesGuard(dirty);
  const [discardAction, setDiscardAction] = useState<"close" | "reload" | null>(
    null,
  );
  function close() {
    if (dirty) setDiscardAction("close");
    else onClose();
  }
  const errors = form.formState.errors;
  const fieldClass = "h-11 bg-background";
  return (
    <form
      onSubmit={(event) => {
        void form.handleSubmit(
          (values) => onSave(values, loadedUpdatedAt),
          () => requestAnimationFrame(() => summary.current?.focus()),
        )(event);
      }}
      className="space-y-6 [&_input]:scroll-my-28 [&_textarea]:scroll-my-28 [&_button]:scroll-my-28"
      noValidate
    >
      <div className="flex items-center justify-between gap-3 py-2">
        <Button
          type="button"
          variant="ghost"
          className="h-11 px-2"
          onClick={close}
          disabled={pending}
        >
          <ArrowLeft
            aria-hidden
            className="size-4 transition-transform duration-(--duration-fast) ease-(--ease-smooth-out) group-hover/button:-translate-x-1 group-focus-visible/button:-translate-x-1 motion-reduce:translate-x-0! motion-reduce:transition-none"
          />
          {t("back")}
        </Button>
        <div className="flex items-center gap-4">
          <p
            className="sr-only text-sm text-muted-foreground sm:not-sr-only"
            role="status"
          >
            {readOnly ? t("readOnly") : dirty ? t("unsaved") : ""}
          </p>
        </div>
      </div>
      {rubric?.locked && (
        <p className="sr-only">
          {t("lockedReason", { count: rubric.reference_count ?? 0 })}
        </p>
      )}
      {error && (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5 p-4"
        >
          <CircleAlert aria-hidden />
          <AlertDescription className="space-y-3">
            <p>{error}</p>
            {conflict && (
              <>
                <p>{t("conflictHelp")}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      if (dirty) setDiscardAction("reload");
                      else onReload();
                    }}
                  >
                    {t("reload")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onReapply}
                    disabled={pending}
                  >
                    {t("reapply")}
                  </Button>
                </div>
              </>
            )}
          </AlertDescription>
        </Alert>
      )}
      {Object.keys(errors).length > 0 && (
        <Alert
          variant="destructive"
          ref={summary}
          tabIndex={-1}
          role="alert"
          className="scroll-mt-24 rounded-xl border border-destructive p-4 text-sm focus-visible:ring-2"
        >
          <AlertDescription>
            <p>{t("validationSummary")}</p>
            <a
              href={
                errors.name
                  ? "#rubric-name"
                  : errors.question_type
                    ? "#rubric-type"
                    : "#criteria-heading"
              }
              className="rounded-sm underline outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("reviewFields")}
            </a>
          </AlertDescription>
        </Alert>
      )}
      <FieldSet
        disabled={readOnly || pending}
        className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]"
      >
        <div className="space-y-6">
          <Card className="gap-5 rounded-xl border-t-4 border-t-sky-500 py-6 [--card-spacing:--spacing(6)]">
            <CardHeader>
              <CardTitle>
                <h2 className="flex items-center gap-3 text-lg font-semibold">
                  <span className="grid size-8 place-items-center rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300">
                    <FileText className="size-4" aria-hidden />
                  </span>
                  {t("details")}
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <Field>
                <FieldLabel
                  className="text-sm font-medium"
                  htmlFor="rubric-name"
                >
                  {t("name")}
                </FieldLabel>
                <Input
                  id="rubric-name"
                  className={fieldClass}
                  maxLength={120}
                  {...form.register("name")}
                  aria-invalid={!!errors.name}
                  aria-describedby="name-error"
                />
                <FieldError id="name-error">{errors.name?.message}</FieldError>
              </Field>
              <Field>
                <FieldLabel
                  className="text-sm font-medium"
                  htmlFor="rubric-description"
                >
                  {t("description")}
                </FieldLabel>
                <Textarea
                  id="rubric-description"
                  maxLength={1000}
                  {...form.register("description")}
                  aria-invalid={!!errors.description}
                  aria-describedby="description-error"
                />
                <FieldError id="description-error">
                  {errors.description?.message}
                </FieldError>
              </Field>
              <Field>
                <FieldLabel
                  className="text-sm font-medium"
                  htmlFor="rubric-type"
                >
                  {t("questionType")}
                </FieldLabel>
                <Controller
                  control={form.control}
                  name="question_type"
                  render={({ field }) => (
                    <QuestionTypeCombobox
                      id="rubric-type"
                      value={field.value}
                      onChange={(value) => {
                        field.onChange(value);
                        field.onBlur();
                      }}
                      invalid={!!errors.question_type}
                      describedBy="type-help type-error"
                      disabled={readOnly || pending}
                    />
                  )}
                />
                <FieldDescription id="type-help">
                  {t("typeHelp")}
                </FieldDescription>
                <FieldError id="type-error">
                  {errors.question_type?.message}
                </FieldError>
              </Field>
            </CardContent>
          </Card>
          <section className="space-y-4" aria-labelledby="criteria-heading">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="criteria-heading"
                tabIndex={-1}
                className="flex items-center gap-3 text-lg font-semibold"
              >
                <span className="grid size-8 place-items-center rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300">
                  <ListChecks className="size-4" aria-hidden />
                </span>
                {t("criteria")}
              </h2>
              <span className="rounded-full bg-violet-500/15 px-2.5 py-0.5 text-sm font-medium text-violet-700 tabular-nums dark:text-violet-300">
                {fields.length}/10
              </span>
            </div>
            {fields.map((field, i) => {
              const error = errors.criteria?.[i];
              const hue = HUES[i % HUES.length];
              return (
                <Card
                  key={field.fieldKey}
                  className={cn(
                    "gap-0 rounded-xl border-t-4 py-0 [--card-spacing:--spacing(6)]",
                    hue.bar,
                  )}
                >
                  <CardHeader className="flex flex-row items-center justify-between border-b bg-muted/30 py-4">
                    <h3 className="flex items-center gap-3 font-medium">
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-lg text-sm font-semibold",
                          hue.chip,
                        )}
                      >
                        {i + 1}
                      </span>
                      {t("criterion")}
                    </h3>
                    {!readOnly && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="size-11 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-destructive/30 dark:hover:bg-destructive/20 dark:hover:text-destructive"
                        disabled={fields.length <= 1}
                        aria-label={t("removeCriterion", { number: i + 1 })}
                        title={t("removeCriterion", { number: i + 1 })}
                        onClick={() => remove(i)}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-4 py-5">
                    <Field>
                      <FieldLabel
                        className="text-sm font-medium"
                        htmlFor={`criterion-${i}`}
                      >
                        {t("criterionName")}
                      </FieldLabel>
                      <Input
                        id={`criterion-${i}`}
                        className={fieldClass}
                        maxLength={160}
                        {...form.register(`criteria.${i}.name`)}
                        aria-invalid={!!error?.name}
                        aria-describedby={`criterion-error-${i}`}
                      />
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                      <Field>
                        <FieldLabel
                          className="text-sm font-medium"
                          htmlFor={`metric-${i}`}
                        >
                          {t("metric")}
                        </FieldLabel>
                        <Controller
                          control={form.control}
                          name={`criteria.${i}.metric_id`}
                          render={({ field: metricField }) => (
                            <Select
                              value={metricField.value}
                              onValueChange={metricField.onChange}
                              disabled={readOnly || pending}
                            >
                              <SelectTrigger
                                id={`metric-${i}`}
                                ref={metricField.ref}
                                onBlur={metricField.onBlur}
                                className="h-11 w-full bg-background data-[size=default]:h-11"
                                aria-invalid={!!error?.metric_id}
                                aria-describedby={`criterion-error-${i}`}
                              >
                                <SelectValue placeholder={t("chooseMetric")} />
                              </SelectTrigger>
                              <SelectContent
                                position="popper"
                                className="motion-reduce:animate-none! motion-reduce:transition-none!"
                              >
                                {metrics.map((m) => (
                                  <SelectItem key={m.id} value={m.id}>
                                    {m.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        />
                      </Field>
                      <Field>
                        <FieldLabel
                          className="text-sm font-medium"
                          htmlFor={`points-${i}`}
                        >
                          {t("maxPoints")}
                        </FieldLabel>
                        <Input
                          id={`points-${i}`}
                          className={`${fieldClass} tabular-nums`}
                          type="number"
                          min={1}
                          max={10}
                          {...form.register(`criteria.${i}.max_points`, {
                            valueAsNumber: true,
                          })}
                          aria-invalid={!!error?.max_points}
                          aria-describedby={`criterion-error-${i}`}
                        />
                      </Field>
                    </div>
                    <Field>
                      <FieldLabel
                        className="text-sm font-medium"
                        htmlFor={`guide-${i}`}
                      >
                        {t("scoringGuide")}
                      </FieldLabel>
                      <Textarea
                        id={`guide-${i}`}
                        className="min-h-28"
                        maxLength={2000}
                        {...form.register(`criteria.${i}.scoring_guide`)}
                        placeholder={t("guidePlaceholder")}
                        aria-invalid={!!error?.scoring_guide}
                        aria-describedby={`criterion-error-${i}`}
                      />
                    </Field>
                    <FieldError id={`criterion-error-${i}`}>
                      {[
                        error?.name?.message,
                        error?.metric_id?.message,
                        error?.max_points?.message,
                        error?.scoring_guide?.message,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </FieldError>
                  </CardContent>
                </Card>
              );
            })}
            {!readOnly && (
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full border-dashed"
                disabled={fields.length >= 10}
                onClick={() => {
                  append(emptyCriterion());
                  requestAnimationFrame(() =>
                    document
                      .getElementById(`criterion-${fields.length}`)
                      ?.focus(),
                  );
                }}
              >
                {t("addCriterion")}
              </Button>
            )}
          </section>
        </div>
        <aside
          className="h-fit lg:sticky lg:top-header-6"
          aria-label={t("summary")}
        >
          <Card className="gap-3 rounded-xl border-t-4 border-t-emerald-500 py-5 [--card-spacing:--spacing(5)]">
            <CardHeader>
              <CardTitle>
                <h2 className="flex items-center gap-3 font-semibold">
                  <span className="grid size-8 place-items-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    <Gauge className="size-4" aria-hidden />
                  </span>
                  {t("summary")}
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                <div className="flex items-center justify-between gap-4 pb-3">
                  <dt className="text-sm text-muted-foreground">
                    {t("criteria")}
                  </dt>
                  <dd className="font-semibold tabular-nums">
                    {fields.length}
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      / 10
                    </span>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 pt-3">
                  <dt className="text-sm text-muted-foreground">
                    {t("totalPoints")}
                  </dt>
                  <dd className="text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                    {criteria.reduce(
                      (n, c) =>
                        n + (Number.isFinite(c.max_points) ? c.max_points : 0),
                      0,
                    )}
                  </dd>
                </div>
              </dl>
              {!readOnly && (
                <MorphButton
                  type="submit"
                  className="mt-5 h-11 w-full rounded-full"
                  disabled={pending || conflict}
                  label={t("save")}
                  busyLabel={t("saving")}
                  phase={pending ? "busy" : "idle"}
                  icon={Save}
                />
              )}
            </CardContent>
          </Card>
        </aside>
      </FieldSet>
      <Dialog
        open={guard.leaving || discardAction !== null}
        onOpenChange={(open) => {
          if (!open) {
            guard.stay();
            setDiscardAction(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("unsaved")}</DialogTitle>
            <DialogDescription>{t("discard")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => {
                guard.stay();
                setDiscardAction(null);
              }}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-11"
              onClick={() => {
                if (discardAction) {
                  const action = discardAction;
                  setDiscardAction(null);
                  if (action === "close") onClose();
                  else onReload();
                } else guard.leave();
              }}
            >
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

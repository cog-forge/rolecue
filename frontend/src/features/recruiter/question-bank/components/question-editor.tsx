"use client";

import { useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  createQuestionFormSchema,
  questionLength,
  type QuestionValues,
} from "../schemas/question-bank-schema";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useFieldMessages } from "@/lib/i18n/use-api-error-message";
import {
  applyFieldMessages,
  onlyFields,
  allFieldsShown,
} from "@/lib/forms/server-field-errors";

// One form for adding and editing a question. The draft stays when the request fails, because
// the parent keeps the editor mounted and only closes it on success.
export function QuestionEditor({
  id,
  label,
  initial = "",
  maxLength,
  pending,
  disabled = false,
  error,
  serverError,
  submitLabel,
  pendingLabel,
  onSubmit,
  onCancel,
  onDirtyChange,
}: {
  id: string;
  label: string;
  initial?: string;
  maxLength: number;
  pending: boolean;
  disabled?: boolean;
  error: string | null;
  // The failed request itself: when the API names the content field, its message goes under the field.
  serverError?: unknown;
  submitLabel: string;
  pendingLabel: string;
  onSubmit: (content: string) => Promise<boolean>;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useTranslations("recruiter.questionBank.editor");
  const v = useTranslations("recruiter.questionBank.validation");
  const tCommon = useTranslations("common");
  const fmt = useFormatters();
  const schema = useMemo(
    () => createQuestionFormSchema(maxLength, v),
    [maxLength, v],
  );
  const {
    register,
    handleSubmit,
    control,
    reset,
    setError,
    formState: { errors, isDirty, isValid },
  } = useForm<QuestionValues>({
    resolver: zodResolver(schema),
    defaultValues: { content: initial },
    mode: "onChange",
  });
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);
  const fieldMessages = useFieldMessages();
  const serverFields = useMemo(
    () =>
      serverError ? fieldMessages(serverError, onlyFields("content")) : [],
    [serverError, fieldMessages],
  );
  useEffect(() => {
    applyFieldMessages(setError, serverFields);
  }, [serverFields, setError]);
  const content = useWatch({ control, name: "content" });
  const fieldError = errors.content?.message;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <form
      noValidate
      aria-label={label}
      className="space-y-2"
      onSubmit={handleSubmit(async (values) => {
        if (await onSubmit(values.content.trim())) reset({ content: initial });
      })}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Textarea
        id={id}
        rows={3}
        className="min-h-28 rounded-xl bg-card text-[15px] leading-relaxed"
        disabled={pending || disabled}
        aria-invalid={!!fieldError}
        aria-describedby={[hintId, fieldError ? errorId : ""]
          .filter(Boolean)
          .join(" ")}
        {...register("content")}
      />
      <p
        id={hintId}
        className="flex justify-between gap-3 text-xs text-muted-foreground"
      >
        <span>{t("hint")}</span>
        <span className="tabular-nums">
          {fmt.number(questionLength(content ?? ""))}/{fmt.number(maxLength)}
        </span>
      </p>
      {fieldError && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {fieldError}
        </p>
      )}
      {error && !allFieldsShown(serverError, serverFields) && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          className="h-9 rounded-full px-4 text-sm"
          disabled={pending || disabled || !isDirty || !isValid}
          aria-busy={pending}
        >
          {pending && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          )}
          {pending ? pendingLabel : submitLabel}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-full px-4 text-sm"
            disabled={pending || disabled}
            onClick={onCancel}
          >
            {tCommon("actions.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

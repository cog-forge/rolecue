"use client";

import { PlaceField } from "@/features/locations/place-field";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type Control,
  type FieldError,
  type UseFormRegisterReturn,
  type UseFormReturn,
} from "react-hook-form";
import {
  FileText,
  LoaderCircle,
  Plus,
  ScanText,
  ScrollText,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Button } from "@/components/ui/button";
import { FileUpload, type FileUploadItem } from "@/components/ui/file-upload";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SearchSelect,
  type SearchSelectOption,
} from "@/components/ui/search-select";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  extractRequirements,
  jobPostingKeys,
  listAvatars,
  listVoices,
  uploadDocument,
} from "../api/job-postings";
import { useBankOptions } from "@/features/recruiter/question-bank-v2/hooks/use-bank-options";
import { levelChoices, levelLabel } from "../utils/levels";
import {
  DEFAULT_EARLY_STOP_RUN,
  MAX_INTERVIEW_DURATION_MINUTES,
  PDF_MAX_BYTES,
  maxEarlyStopRun,
  createPostingFormSchema,
  requirementTargets,
  runeLength,
  TEXT_MAX,
  TEXT_MIN,
  type JobPosting,
  type PostingValues,
} from "../schemas/job-posting-schema";
import { isAccessDenied } from "../utils/api-error";
import { ContactWarning, PolicyLink } from "./contact-warning";
import {
  DraftCheckDialog,
  DraftRemarksNotice,
  draftIssueField,
  useDraftCheck,
} from "./draft-check";
import { InterviewerPreview } from "./interviewer-preview";
import { SalaryAmountInput } from "./salary-amount-input";
import { VoicePreviewButton } from "./voice-preview-button";
import { JdDocumentLink } from "./jd-document-link";
import { Notice } from "./notice";
import {
  useApiErrorMessage,
  useFieldMessages,
} from "@/lib/i18n/use-api-error-message";
import {
  applyFieldMessages,
  allFieldsShown,
  scrollToFirstFieldError,
  type FieldMessageOptions,
} from "@/lib/forms/server-field-errors";
import { useEmploymentType } from "@/lib/i18n/employment-type";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { useVoiceLabel } from "@/lib/i18n/voice-accent";
import { salaryCurrencies, type SalaryCurrency } from "@/lib/salary/currency";
import { isWideSalaryRange } from "@/lib/salary/salary-range";
import { requiredStar } from "@/components/ui/required-mark";

// The JD is a PDF; the API stores it and reads its text.
const PDF_FILE_TYPES = "application/pdf,.pdf";
const isPdf = (file: File) =>
  file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

// API field names a save can refuse that this form also has under the same name.
const postingServerFields = new Set([
  "title",
  "seniority_level",
  "refinement_note",
  "location",
  "employment_type",
  "salary_min",
  "salary_max",
  "salary_currency",
  "interview_duration",
  "target_question_count",
  "early_stop_run",
  "required_avatar_id",
  "required_voice_id",
  "raw_text",
]);

// The JD PDF the API names as document_id is the form's raw_text field.
const postingFieldName = (field: string) =>
  field === "document_id" ? "raw_text" : field;

const employmentTypes = [
  ["fullTime", "Full-time"],
  ["partTime", "Part-time"],
  ["freelance", "Freelance"],
] as const;

// Amounts that read as a monthly salary in each currency, as examples in the empty fields.
const salaryExamples: Record<SalaryCurrency, { min: number; max: number }> = {
  USD: { min: 1_000, max: 2_000 },
  VND: { min: 20_000_000, max: 30_000_000 },
};

export type PostingFormLocks = Readonly<{
  textEditable: boolean;
  requirementsLocked: boolean;
}>;

export function PostingForm({
  mode,
  posting,
  defaultValues,
  locks,
  submitting,
  submitError,
  serverError,
  onDirtyChange,
  onSubmit,
}: {
  mode: "create" | "edit";
  posting?: JobPosting;
  defaultValues: PostingValues;
  locks: PostingFormLocks;
  submitting: boolean;
  submitError: string | null;
  // The failed save: a field the API names gets its message under that field.
  serverError?: unknown;
  onDirtyChange?: (dirty: boolean) => void;
  // requirementsChecked: the AI read these requirement names, so the save need not check them again.
  onSubmit: (
    values: PostingValues,
    requirementsChanged: boolean,
    requirementsChecked: boolean,
  ) => void;
}) {
  const employmentType = useEmploymentType();
  const voiceLabel = useVoiceLabel();
  const t = useTranslations("recruiter.postings.form");
  const tp = useTranslations("recruiter.postings");
  const th = useTranslations("recruiter.questionBank.hybrid");
  const bank = useBankOptions();
  const v = useTranslations("recruiter.postings.validation");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const cache = useQueryClient();
  const existingInterviewDuration = posting?.interview_duration;
  const coreQuestionCount = posting?.core_question_count;
  const existingEarlyStopRun = posting?.early_stop_run;
  const schema = useMemo(
    () =>
      createPostingFormSchema(
        v,
        existingInterviewDuration,
        coreQuestionCount,
        existingEarlyStopRun,
      ),
    [v, existingInterviewDuration, coreQuestionCount, existingEarlyStopRun],
  );
  const form = useForm<PostingValues>({
    resolver: zodResolver(schema),
    defaultValues,
    mode: "onTouched",
  });
  const {
    control,
    register,
    handleSubmit,
    setValue,
    getValues,
    setError,
    clearErrors,
    getFieldState,
    setFocus,
    trigger,
    formState: { errors, isDirty, dirtyFields },
  } = form;
  const rows = useFieldArray({ control, name: "requirements" });
  const formRef = useRef<HTMLFormElement>(null);
  const fieldMessages = useFieldMessages();
  const serverFields = useMemo(() => {
    if (!serverError) return [];
    const options: FieldMessageOptions = {
      name: ({ field, index }) => {
        if (field === "requirements")
          return index === null ? null : `requirements.${index}.name`;
        const name = postingFieldName(field);
        return postingServerFields.has(name) ? name : null;
      },
      reason: ({ field, reason }) => {
        if (field === "refinement_note")
          return reason === "injection" ? v("refinementInjection") : undefined;
        if (field !== "requirements") return undefined;
        const names: Record<string, string> = {
          too_short: v("requirementNameTooShort"),
          no_letter: v("requirementNameNoLetter"),
          repeated: v("requirementNameRepeated"),
          contact: v("requirementNameContact"),
          injection: v("requirementNameInjection"),
        };
        return reason ? names[reason] : undefined;
      },
    };
    return fieldMessages(serverError, options);
  }, [serverError, fieldMessages, v]);
  // A refused field this form cannot show (or none at all) keeps the banner, which names it.
  const allServerFieldsShown = allFieldsShown(serverError, serverFields);
  useEffect(() => {
    if (!applyFieldMessages(setError, serverFields)) return;
    scrollToFirstFieldError(formRef.current);
  }, [serverFields, setError]);
  const [fileError, setFileError] = useState<string | null>(null);
  // Contact details found in the last JD that was read, while it can still be replaced. Not taken from the
  // upload request: a next upload that fails leaves this JD, and its warning, in place.
  const [jdContacts, setJdContacts] = useState<string[]>([]);

  const avatars = useQuery({
    queryKey: jobPostingKeys.avatars(user.id),
    queryFn: ({ signal }) => listAvatars(signal),
    retry: false,
    // Models are created in Personal Avatar Studio, usually in another tab: refresh on return.
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const voices = useQuery({
    queryKey: jobPostingKeys.voices(user.id),
    queryFn: ({ signal }) => listVoices(signal),
    staleTime: 10 * 60_000,
    retry: false,
  });

  const extract = useMutation({
    mutationFn: (rawText: string) => extractRequirements(rawText),
    retry: false,
    onError: (error) => {
      if (isAccessDenied(error))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
    },
    onSuccess: (suggestion) => {
      if (!getValues("title").trim() && suggestion.title)
        setValue("title", suggestion.title, {
          shouldDirty: true,
          shouldValidate: true,
        });
      if (suggestion.seniority_level)
        setValue("seniority_level", suggestion.seniority_level, {
          shouldDirty: true,
          shouldValidate: true,
        });
      setValue("requirements", suggestion.requirements, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("confirmed", false, { shouldDirty: true });
      gooeyToast.success(t("suggested.title"), {
        description:
          suggestion.requirements.length > 0
            ? t("suggested.ready", { count: suggestion.requirements.length })
            : t("suggested.none"),
      });
    },
  });

  const upload = useMutation({
    mutationFn: (file: File) => uploadDocument(file),
    retry: false,
    onError: (error) => {
      if (isAccessDenied(error))
        void cache.invalidateQueries({ queryKey: ["auth", "me"] });
    },
    onSuccess: (document, file) => {
      const options = {
        shouldDirty: true,
        shouldValidate: true,
        shouldTouch: true,
      };
      setValue("document_id", document.document_id, options);
      setValue("file_name", file.name, options);
      setValue("raw_text", document.raw_text, options);
      setJdContacts(document.contact_details);
    },
  });

  const avatarId = useWatch({ control, name: "required_avatar_id" });
  const rawText = useWatch({ control, name: "raw_text" });
  const fileName = useWatch({ control, name: "file_name" });
  const jdSource = useWatch({ control, name: "jd_source" });
  // What the other way of giving the JD holds, so switching between the PDF and typed text loses nothing.
  const otherSource = useRef({
    pdf:
      defaultValues.jd_source === "pdf"
        ? {
            document_id: defaultValues.document_id,
            file_name: defaultValues.file_name,
            raw_text: defaultValues.raw_text,
          }
        : { document_id: "", file_name: "", raw_text: "" },
    text: defaultValues.jd_source === "text" ? defaultValues.raw_text : "",
  });
  const requirementValues = useWatch({ control, name: "requirements" });
  const seniority = useWatch({ control, name: "seniority_level" });
  const refinement = useWatch({ control, name: "refinement_note" });
  const earlyStopOff = useWatch({ control, name: "early_stop_off" });
  const targetQuestions = useWatch({ control, name: "target_question_count" });
  const earlyStopMax = maxEarlyStopRun(coreQuestionCount, targetQuestions);
  // The bound follows "Total Interview Questions": re-check a typed run when the target changes.
  useEffect(() => {
    if (getFieldState("early_stop_run").isTouched)
      void trigger("early_stop_run");
  }, [targetQuestions, getFieldState, trigger]);
  const textLength = runeLength(rawText.trim());

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);
  // A new JD PDF needs its requirements reviewed again, like a seniority or requirement change.
  // Never infer requirementsChanged from core_question_count === 0 so editing Title/Salary stays $0 AI.
  const requirementsChanged =
    mode === "create" ||
    Boolean(dirtyFields.refinement_note) ||
    Boolean(dirtyFields.requirements) ||
    Boolean(dirtyFields.seniority_level) ||
    Boolean(dirtyFields.document_id) ||
    Boolean(dirtyFields.raw_text);

  // The confirmation covers the JD, seniority and requirements as they were when it was ticked;
  // changing any of them afterwards, by hand or by suggestion, asks for it again.
  const reviewedInputs = JSON.stringify([
    rawText,
    seniority,
    requirementValues,
    refinement,
  ]);
  const confirmedInputs = useRef<string | null>(null);
  useEffect(() => {
    if (
      confirmedInputs.current !== null &&
      confirmedInputs.current !== reviewedInputs
    ) {
      confirmedInputs.current = null;
      setValue("confirmed", false, { shouldDirty: true });
    }
  }, [reviewedInputs, setValue]);
  // The AI reads the posting before a save that changes what it looks at. A remark about a locked field would
  // ask for a change nobody can make.
  const draftCheck = useDraftCheck(
    ({ field }) =>
      !locks.requirementsLocked ||
      field === "location" ||
      field === "employment_type" ||
      field === "salary",
  );
  const needsDraftCheck =
    requirementsChanged ||
    Boolean(
      dirtyFields.title ||
      dirtyFields.location ||
      dirtyFields.employment_type ||
      dirtyFields.salary_min ||
      dirtyFields.salary_max ||
      dirtyFields.salary_currency,
    );
  const busy =
    submitting || draftCheck.checking || extract.isPending || upload.isPending;
  const questionCount = posting?.core_question_count ?? 0;

  const switchSource = (next: PostingValues["jd_source"]) => {
    const current = getValues("jd_source");
    if (next === current) return;
    const options = { shouldDirty: true };
    if (current === "pdf")
      otherSource.current.pdf = {
        document_id: getValues("document_id"),
        file_name: getValues("file_name"),
        raw_text: getValues("raw_text"),
      };
    else otherSource.current.text = getValues("raw_text");
    const pdf = otherSource.current.pdf;
    setValue("jd_source", next, options);
    setValue("document_id", next === "pdf" ? pdf.document_id : "", options);
    setValue("file_name", next === "pdf" ? pdf.file_name : "", options);
    setValue(
      "raw_text",
      next === "pdf" ? pdf.raw_text : otherSource.current.text,
      options,
    );
    clearErrors("raw_text");
    setFileError(null);
    upload.reset();
    extract.reset();
  };

  const loadFile = (file: File | undefined) => {
    if (!file) return;
    upload.reset();
    if (!isPdf(file)) {
      setFileError(t("pdf.notPdf"));
      return;
    }
    if (file.size > PDF_MAX_BYTES) {
      setFileError(t("pdf.tooLarge"));
      return;
    }
    setFileError(null);
    upload.mutate(file);
  };

  const uploadMessage = upload.isError
    ? errorMessage(upload.error, t("pdf.uploadFailed"))
    : null;

  const pendingFile = upload.variables;
  const uploadItems: FileUploadItem[] = [];
  if (fileName && !upload.isPending) {
    uploadItems.push({
      id: `saved-${fileName}`,
      name: fileName,
      size: upload.isSuccess ? pendingFile?.size : undefined,
      status: "success",
    });
  }
  if (pendingFile && (upload.isPending || upload.isError)) {
    uploadItems.push({
      id: `upload-${pendingFile.name}`,
      name: pendingFile.name,
      size: pendingFile.size,
      type: pendingFile.type,
      file: pendingFile,
      status: upload.isPending ? "uploading" : "error",
      statusLabel: upload.isPending ? t("pdf.reading") : undefined,
      error: uploadMessage ?? undefined,
    });
  }

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const formEl = event.currentTarget;
    void handleSubmit(
      (values) => {
        if (submitting) return;
        if (requirementsChanged && !values.confirmed) {
          setError(
            "confirmed",
            {
              type: "manual",
              message: v("confirmRequired"),
            },
            { shouldFocus: true },
          );
          scrollToFirstFieldError(formEl);
          return;
        }
        if (needsDraftCheck)
          draftCheck.run(values, (checked) =>
            onSubmit(values, requirementsChanged, checked),
          );
        else onSubmit(values, requirementsChanged, false);
      },
      () => {
        scrollToFirstFieldError(formEl);
      },
    )(event);
  };

  const typed = jdSource === "text";
  const extractMessage = extract.isError
    ? t(typed ? "suggest.failedText" : "suggest.failed", {
        reason: errorMessage(extract.error, t("suggest.failedReason")),
      })
    : null;
  const extractDisabledReason = locks.requirementsLocked
    ? t("suggest.disabledLocked")
    : textLength === 0
      ? t(typed ? "suggest.disabledNoText" : "suggest.disabledNoPdf", {
          min: TEXT_MIN,
        })
      : textLength < TEXT_MIN
        ? t(
            typed ? "suggest.disabledTooShortText" : "suggest.disabledTooShort",
            {
              count: textLength,
              min: TEXT_MIN,
            },
          )
        : null;

  return (
    <form
      ref={formRef}
      aria-label={mode === "create" ? t("createLabel") : t("editLabel")}
      noValidate
      onSubmit={handleFormSubmit}
    >
      <p className="flex items-start gap-2 pb-5 text-sm leading-relaxed text-muted-foreground">
        <ScrollText
          className="mt-0.5 size-4 shrink-0 text-brand-primary-ink"
          aria-hidden
        />
        <span>
          {t.rich("policy", {
            policy: (chunks) => <PolicyLink>{chunks}</PolicyLink>,
          })}
        </span>
      </p>
      <FormSection
        step="01"
        title={t("jd.title")}
        contentClassName="space-y-4"
        description={locks.textEditable ? undefined : t("jd.locked")}
      >
        {posting?.has_document && !typed && !dirtyFields.document_id && (
          <JdDocumentLink postingId={posting.id} />
        )}
        {locks.textEditable ? (
          <>
            <SlidingTabs
              variant="pill"
              value={jdSource}
              onValueChange={(value) => {
                if (value === "pdf" || value === "text") switchSource(value);
              }}
              aria-label={t("source.label")}
              className="gap-4"
              listClassName="h-auto! w-full items-stretch rounded-2xl bg-muted/70 p-1 sm:w-fit"
              triggerClassName="h-auto min-h-11 min-w-0 rounded-xl px-2.5 whitespace-normal data-active:text-rolecue-brand motion-reduce:transition-none sm:flex-none sm:px-4 sm:whitespace-nowrap [&>span[aria-hidden=true]]:rounded-xl"
              tabs={[
                {
                  value: "pdf",
                  label: (
                    <>
                      <Upload aria-hidden="true" /> {t("source.pdf")}
                    </>
                  ),
                  disabled: busy,
                  content: (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <FileUpload
                          inputId="posting-pdf"
                          value={uploadItems}
                          accept={PDF_FILE_TYPES}
                          multiple={false}
                          disabled={busy}
                          title={t("pdf.dropHere")}
                          description={
                            mode === "edit"
                              ? t("pdf.hintEdit")
                              : t("pdf.hintCreate")
                          }
                          browseLabel={
                            rawText ? t("pdf.replace") : t("pdf.upload")
                          }
                          describedBy={describedBy(
                            "posting-pdf",
                            false,
                            errors.raw_text,
                          )}
                          onFilesAdded={(_, [file]) => loadFile(file)}
                          onRetry={
                            upload.isError && !isAccessDenied(upload.error)
                              ? ({ file }) => loadFile(file)
                              : undefined
                          }
                        />
                        <FieldErrorText
                          id="posting-pdf"
                          error={errors.raw_text}
                        />
                        {fileError && (
                          <p role="alert" className="text-sm text-destructive">
                            {fileError}
                          </p>
                        )}
                      </div>
                      <ContactWarning
                        excerpts={jdContacts}
                        advice="chooseAgain"
                      />
                      {rawText && (
                        <div className="space-y-1">
                          <p className="text-sm font-medium">
                            {t("pdf.textRead")}
                          </p>
                          <div
                            tabIndex={0}
                            aria-label={t("pdf.textRead")}
                            className="max-h-72 overflow-y-auto rounded-xl bg-muted p-4 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
                          >
                            {rawText}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {t("pdf.characters", { count: textLength })}
                          </p>
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  value: "text",
                  label: (
                    <>
                      <FileText aria-hidden="true" /> {t("source.text")}
                    </>
                  ),
                  disabled: busy,
                  content: (
                    <div className="space-y-2">
                      <label
                        htmlFor="posting-jd-text"
                        className={cn("text-sm font-medium", requiredStar)}
                      >
                        {t("text.label")}
                      </label>
                      <Textarea
                        id="posting-jd-text"
                        {...register("raw_text")}
                        aria-required
                        rows={12}
                        disabled={busy}
                        aria-invalid={Boolean(errors.raw_text)}
                        aria-describedby={describedBy(
                          "posting-jd-text",
                          true,
                          errors.raw_text,
                        )}
                        placeholder={t("text.placeholder")}
                        className="min-h-64 resize-y rounded-xl bg-muted/30 px-4 py-3 leading-relaxed"
                      />
                      <div
                        id="posting-jd-text-hint"
                        className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"
                      >
                        <span>
                          {mode === "edit"
                            ? t("text.hintEdit")
                            : t("text.hintCreate", {
                                min: TEXT_MIN,
                                max: TEXT_MAX,
                              })}
                        </span>
                        <span
                          className={cn(
                            "tabular-nums",
                            textLength > TEXT_MAX && "text-destructive",
                          )}
                        >
                          {t("pdf.characters", { count: textLength })}
                        </span>
                      </div>
                      <FieldErrorText
                        id="posting-jd-text"
                        error={errors.raw_text}
                      />
                    </div>
                  ),
                },
              ]}
            />
            <div
              className={cn(
                "space-y-2 rounded-lg border p-3.5 transition-colors",
                !locks.requirementsLocked && textLength >= TEXT_MIN
                  ? "border-rolecue-brand/30 bg-rolecue-brand/[0.05]"
                  : "border-border/70 bg-muted/25",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={
                    !locks.requirementsLocked &&
                    textLength >= TEXT_MIN &&
                    rows.fields.length === 0
                      ? "default"
                      : "outline"
                  }
                  className="h-10 cursor-pointer rounded-full px-4 disabled:cursor-not-allowed"
                  disabled={
                    busy || locks.requirementsLocked || textLength < TEXT_MIN
                  }
                  aria-busy={extract.isPending}
                  aria-describedby="posting-extract-hint"
                  onClick={() => extract.mutate(getValues("raw_text"))}
                >
                  {extract.isPending ? (
                    <LoaderCircle
                      className="size-4 animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                  ) : (
                    <ScanText aria-hidden />
                  )}
                  {extract.isPending
                    ? t("suggest.reading")
                    : t("suggest.button")}
                </Button>
              </div>
              <p
                id="posting-extract-hint"
                className="text-xs text-muted-foreground tabular-nums"
              >
                {extractDisabledReason ?? t("suggest.hint")}
              </p>
            </div>
            {extractMessage && (
              <p role="alert" className="text-sm text-destructive">
                {extractMessage}
              </p>
            )}
          </>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-xl bg-muted p-4 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
            {rawText}
          </div>
        )}
      </FormSection>

      <FormSection
        id="posting-requirements"
        step="02"
        title={t("role.title")}
        contentClassName="space-y-5"
      >
        <TextField
          id="posting-title"
          label={t("role.titleLabel")}
          required
          placeholder={t("role.titlePlaceholder")}
          error={errors.title}
          disabled={busy}
          registration={register("title")}
        />
        {locks.requirementsLocked ? (
          <LockedRequirements posting={posting} />
        ) : (
          <>
            {mode === "edit" && questionCount > 0 && (
              <Notice tone="warning">
                <p>{t("role.questionsWarning", { count: questionCount })}</p>
              </Notice>
            )}
            <div className="space-y-2">
              <label
                htmlFor="posting-seniority"
                className={cn("text-sm font-medium", requiredStar)}
              >
                {t("role.seniorityLabel")}
              </label>
              <Controller
                control={control}
                name="seniority_level"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    disabled={busy}
                    onValueChange={(value) => field.onChange(value)}
                  >
                    <SelectTrigger
                      ref={field.ref}
                      id="posting-seniority"
                      className="w-full max-w-xs bg-card shadow-none data-[size=default]:h-11"
                      aria-invalid={!!errors.seniority_level}
                      aria-describedby={describedBy(
                        "posting-seniority",
                        false,
                        errors.seniority_level,
                      )}
                      onBlur={field.onBlur}
                    >
                      <SelectValue
                        placeholder={t("role.seniorityPlaceholder")}
                      />
                    </SelectTrigger>
                    <SelectContent position="popper" align="start">
                      {levelChoices(
                        bank.list("seniority"),
                        bank.nameOf,
                        tp,
                        field.value || undefined,
                      ).map((level) => (
                        <SelectItem key={level.value} value={level.value}>
                          {level.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldErrorText
                id="posting-seniority"
                error={errors.seniority_level}
              />
            </div>

            <fieldset
              className="space-y-3"
              aria-describedby="posting-requirements-error"
            >
              <legend className="text-sm font-medium">
                {t("role.requirementsLegend")}
              </legend>
              {rows.fields.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  {t("role.noRequirements")}
                </p>
              ) : (
                <ul className="space-y-3">
                  {rows.fields.map((row, index) => {
                    const nameError = errors.requirements?.[index]?.name;
                    const label =
                      requirementValues[index]?.name.trim() ||
                      t("role.requirementFallback", { number: index + 1 });
                    return (
                      <li
                        key={row.id}
                        className="grid gap-2 rounded-lg border bg-card p-3 transition-colors duration-(--duration-quick) focus-within:border-foreground/30 hover:border-foreground/20 sm:grid-cols-[minmax(0,1fr)_12rem_9rem_auto] sm:items-start"
                      >
                        <div className="space-y-1">
                          <label
                            htmlFor={`requirement-${index}-name`}
                            className="text-xs font-medium"
                          >
                            {t("role.requirementLabel", { number: index + 1 })}
                          </label>
                          <Input
                            id={`requirement-${index}-name`}
                            className="h-11"
                            disabled={busy}
                            aria-invalid={!!nameError}
                            aria-describedby={
                              nameError
                                ? `requirement-${index}-name-error`
                                : undefined
                            }
                            {...register(`requirements.${index}.name`)}
                          />
                          <FieldErrorText
                            id={`requirement-${index}-name`}
                            error={nameError}
                          />
                        </div>
                        <RowSelect
                          id={`requirement-${index}-target`}
                          label={t("role.kind")}
                          control={control}
                          name={`requirements.${index}.target`}
                          disabled={busy}
                          options={requirementTargets.map((target) => ({
                            value: target,
                            label: tp(`target.${target}`),
                          }))}
                        />
                        <RowSelect
                          id={`requirement-${index}-type`}
                          label={t("role.priority")}
                          control={control}
                          name={`requirements.${index}.type`}
                          disabled={busy}
                          options={[
                            {
                              value: "required",
                              label: tp("priority.required"),
                            },
                            {
                              value: "preferred",
                              label: tp("priority.preferred"),
                            },
                          ]}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          className="size-11 self-end"
                          disabled={busy}
                          aria-label={t("role.remove", { name: label })}
                          onClick={() => rows.remove(index)}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-full px-4"
                disabled={busy}
                onClick={() =>
                  rows.append({
                    name: "",
                    target: "programming_language",
                    type: "required",
                  })
                }
              >
                <Plus aria-hidden />
                {t("role.add")}
              </Button>
              {errors.requirements?.root?.message ||
              errors.requirements?.message ? (
                <p
                  id="posting-requirements-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {errors.requirements?.root?.message ??
                    errors.requirements?.message}
                </p>
              ) : null}
            </fieldset>

            <TextField
              id="posting-refinement"
              label={t("role.refinementLabel")}
              placeholder={t("role.refinementPlaceholder")}
              hint={t("role.refinementHint")}
              registration={register("refinement_note")}
              disabled={busy}
              error={errors.refinement_note}
              multiline
            />

            {requirementsChanged && (
              <div className="space-y-1.5 rounded-lg border border-tone-sun/25 bg-tone-sun-soft px-4 py-3">
                <div className="flex min-h-11 items-center gap-3">
                  <Controller
                    control={control}
                    name="confirmed"
                    render={({ field }) => (
                      <Checkbox
                        id="posting-confirmed"
                        checked={field.value}
                        disabled={busy}
                        aria-invalid={!!errors.confirmed}
                        aria-describedby={
                          errors.confirmed
                            ? "posting-confirmed-error"
                            : undefined
                        }
                        onCheckedChange={(checked) => {
                          field.onChange(checked === true);
                          confirmedInputs.current =
                            checked === true ? reviewedInputs : null;
                          if (checked === true) clearErrors("confirmed");
                        }}
                      />
                    )}
                  />
                  <label
                    htmlFor="posting-confirmed"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("role.confirm")}
                  </label>
                </div>
                <FieldErrorText
                  id="posting-confirmed"
                  error={errors.confirmed}
                />
              </div>
            )}
          </>
        )}
      </FormSection>

      <FormSection
        step="03"
        title={t("details.title")}
        contentClassName="grid gap-4 sm:grid-cols-2"
      >
        <div className="space-y-2">
          <label
            htmlFor="posting-location"
            className={cn("text-sm font-medium", requiredStar)}
          >
            {t("details.location")}
          </label>
          <Controller
            control={control}
            name="location"
            render={({ field }) => (
              <PlaceField
                id="posting-location"
                userId={user.id}
                disabled={busy}
                invalid={!!errors.location}
                describedBy={describedBy(
                  "posting-location",
                  false,
                  errors.location,
                )}
                ref={field.ref}
                value={field.value ?? ""}
                onBlur={field.onBlur}
                onChange={field.onChange}
              />
            )}
          />
          <FieldErrorText id="posting-location" error={errors.location} />
        </div>
        <div className="min-w-0 space-y-2">
          <label
            htmlFor="posting-employment-type"
            className={cn("text-sm font-medium", requiredStar)}
          >
            {t("details.employmentType")}
          </label>
          <Controller
            control={control}
            name="employment_type"
            render={({ field, fieldState: { error } }) => {
              const options = [
                { value: "", label: t("details.employmentTypeUnset") },
                ...employmentTypes.map(([key, value]) => ({
                  value,
                  label: t(`details.employmentTypes.${key}`),
                })),
              ];
              const legacy = defaultValues.employment_type;
              if (
                legacy &&
                !options.some((option) => option.value === legacy)
              ) {
                options.push({ value: legacy, label: employmentType(legacy) });
              }
              return (
                <Select
                  value={String(
                    options.findIndex((option) => option.value === field.value),
                  )}
                  onValueChange={(index) =>
                    field.onChange(options[Number(index)].value)
                  }
                  disabled={busy}
                >
                  <SelectTrigger
                    id="posting-employment-type"
                    className="w-full bg-card shadow-none data-[size=default]:h-11"
                    ref={field.ref}
                    onBlur={field.onBlur}
                    aria-invalid={!!error}
                    aria-describedby={describedBy(
                      "posting-employment-type",
                      false,
                      error,
                    )}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    {options.map((option, index) => (
                      <SelectItem key={option.value} value={String(index)}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              );
            }}
          />
          <FieldErrorText
            id="posting-employment-type"
            error={errors.employment_type}
          />
        </div>
        <SalaryFields form={form} disabled={busy} />
        <TextField
          id="posting-duration"
          label={t("details.interviewDuration")}
          hint={t("details.durationHint", {
            max: MAX_INTERVIEW_DURATION_MINUTES,
          })}
          placeholder={t("details.durationRange", {
            max: MAX_INTERVIEW_DURATION_MINUTES,
          })}
          inputMode="numeric"
          error={errors.interview_duration}
          disabled={busy}
          registration={register("interview_duration")}
        />
        <TextField
          id="posting-target-questions"
          required
          label={th("targetLabel")}
          placeholder="1–100"
          inputMode="numeric"
          error={errors.target_question_count}
          disabled={busy}
          registration={register("target_question_count")}
        />
      </FormSection>

      <FormSection
        step="04"
        title={t("interviewer.title")}
        contentClassName="grid gap-4 sm:grid-cols-2"
      >
        <PickerField
          id="posting-avatar"
          label={t("interviewer.modelLabel")}
          placeholder={t("interviewer.modelPlaceholder")}
          control={control}
          name="required_avatar_id"
          error={errors.required_avatar_id}
          disabled={busy}
          loading={avatars.isPending}
          failed={avatars.isError}
          onRetry={() => void avatars.refetch()}
          options={(avatars.data?.items ?? []).map((avatar) => ({
            value: avatar.id,
            label: avatar.name,
          }))}
          current={posting?.required_avatar ?? null}
          emptyText={t.rich("interviewer.modelEmpty", { studio: studioLink })}
          hint={t.rich("interviewer.modelHint", { studio: studioLink })}
        />
        <PickerField
          id="posting-voice"
          label={t("interviewer.voiceLabel")}
          placeholder={t("interviewer.voicePlaceholder")}
          control={control}
          name="required_voice_id"
          error={errors.required_voice_id}
          disabled={busy}
          loading={voices.isPending}
          failed={voices.isError}
          onRetry={() => void voices.refetch()}
          options={(voices.data?.items ?? []).map((voice) => ({
            value: voice.id,
            label: voiceLabel(voice.name, voice.locale),
          }))}
          current={posting?.required_voice ?? null}
          emptyText={t("interviewer.voiceEmpty")}
          action={(value) => (
            <VoicePreviewButton
              voiceId={value}
              name={
                voices.data?.items.find((v) => v.id === value)?.name ??
                posting?.required_voice?.name ??
                ""
              }
            />
          )}
        />
        <div className="space-y-3">
          <TextField
            id="posting-early-stop"
            label={t("interviewer.earlyStop")}
            hint={
              earlyStopOff
                ? t("interviewer.earlyStopOffHint")
                : t("interviewer.earlyStopHint", {
                    default: DEFAULT_EARLY_STOP_RUN,
                    max: earlyStopMax,
                  })
            }
            placeholder={t("interviewer.earlyStopPlaceholder", {
              default: DEFAULT_EARLY_STOP_RUN,
            })}
            inputMode="numeric"
            error={earlyStopOff ? undefined : errors.early_stop_run}
            disabled={busy || earlyStopOff}
            registration={register("early_stop_run")}
          />
          <Controller
            control={control}
            name="early_stop_off"
            render={({ field }) => (
              <label
                htmlFor="posting-early-stop-off"
                className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"
              >
                <Switch
                  id="posting-early-stop-off"
                  checked={field.value}
                  disabled={busy}
                  onCheckedChange={(checked) => {
                    field.onChange(checked);
                    void trigger("early_stop_run");
                  }}
                  onBlur={field.onBlur}
                />
                <span
                  className={cn(
                    field.value
                      ? "font-medium text-brand-primary-ink"
                      : "text-muted-foreground",
                  )}
                >
                  {t("interviewer.earlyStopOff")}
                </span>
              </label>
            )}
          />
        </div>
        {avatarId && (
          <div className="sm:col-span-2">
            <InterviewerPreview
              key={avatarId}
              userId={user.id}
              avatarId={avatarId}
            />
          </div>
        )}
      </FormSection>

      {submitError && !allServerFieldsShown && (
        <Notice role="alert" tone="danger">
          <p className="text-destructive">{submitError}</p>
        </Notice>
      )}

      {draftCheck.unanswered && (
        <div className="pb-6">
          <DraftRemarksNotice
            remarks={draftCheck.unanswered}
            control={control}
          />
        </div>
      )}
      {/* The save bar stays in reach on a long form. */}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t bg-card/95 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <Button
          type="submit"
          className="h-10 rounded-full px-5"
          disabled={
            busy || (mode === "edit" && !isDirty && !requirementsChanged)
          }
          aria-busy={submitting || draftCheck.checking}
        >
          {(submitting || draftCheck.checking) && (
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden
            />
          )}
          {draftCheck.checking
            ? tp("draftCheck.checking")
            : submitting
              ? tCommon("actions.saving")
              : mode === "create"
                ? th("saveAndSetupQuestions")
                : t("submit.save")}
        </Button>
        <Button asChild variant="ghost" className="h-10 rounded-full px-4">
          <Link href={routes.recruiter.jobPostings}>
            {tCommon("actions.cancel")}
          </Link>
        </Button>
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-muted-foreground"
        >
          {draftCheck.checking
            ? tp("draftCheck.checkingHint")
            : submitting
              ? t("status.saving")
              : mode === "edit" && isDirty
                ? t("status.unsaved")
                : ""}
        </p>
      </div>
      <DraftCheckDialog
        open={draftCheck.open}
        remarks={draftCheck.remarks}
        onBack={draftCheck.goBack}
        onBackFocus={() => {
          const first = draftCheck.unanswered?.issues[0];
          if (first) setFocus(draftIssueField(first, getValues()));
        }}
        onContinue={draftCheck.continueAnyway}
      />
    </form>
  );
}

function describedBy(id: string, hint: boolean, error?: FieldError) {
  return (
    [hint ? `${id}-hint` : "", error ? `${id}-error` : ""]
      .filter(Boolean)
      .join(" ") || undefined
  );
}

function FieldErrorText({ id, error }: { id: string; error?: FieldError }) {
  if (!error?.message) return null;
  return (
    <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
      {error.message}
    </p>
  );
}

function TextField({
  id,
  label,
  hint,
  error,
  disabled,
  registration,
  inputMode,
  multiline,
  placeholder,
  required,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: FieldError;
  disabled: boolean;
  registration: UseFormRegisterReturn;
  inputMode?: "numeric";
  multiline?: boolean;
  placeholder?: string;
}) {
  const field = {
    id,
    placeholder,
    disabled,
    "aria-invalid": !!error,
    "aria-describedby": describedBy(id, !!hint, error),
    ...registration,
  };
  return (
    <div className="space-y-2">
      <label
        htmlFor={id}
        className={cn("text-sm font-medium", required && requiredStar)}
      >
        {label}
      </label>
      {multiline ? (
        <Textarea rows={3} {...field} />
      ) : (
        <Input inputMode={inputMode} className="h-11" {...field} />
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldErrorText id={id} error={error} />
    </div>
  );
}

type FormControl = Control<PostingValues>;

// The salary range: its currency, then both amounts in that currency.
function SalaryFields({
  form: { control, setValue, clearErrors },
  disabled,
}: {
  form: UseFormReturn<PostingValues>;
  disabled: boolean;
}) {
  const t = useTranslations("recruiter.postings.form.details");
  const [currency, min, max] = useWatch({
    control,
    name: ["salary_currency", "salary_min", "salary_max"],
  });
  const wide =
    /^\d+$/.test(min) &&
    /^\d+$/.test(max) &&
    isWideSalaryRange(Number(min), Number(max));
  const hintId = "posting-salary-hint";
  return (
    <div
      role="group"
      aria-label={t("salaryRange")}
      className="grid gap-4 sm:col-span-2 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)]"
    >
      <Controller
        control={control}
        name="salary_currency"
        render={({ field, fieldState: { error } }) => (
          <div className="space-y-2">
            <label
              htmlFor="posting-salary-currency"
              className={cn("text-sm font-medium", requiredStar)}
            >
              {t("salaryCurrency")}
            </label>
            <Select
              value={field.value}
              disabled={disabled}
              onValueChange={(next) => {
                if (!next || next === field.value) return;
                field.onChange(next);
                // Amounts are never converted, so 20,000,000 typed as VND must not become USD.
                setValue("salary_min", "", { shouldDirty: true });
                setValue("salary_max", "", { shouldDirty: true });
                clearErrors(["salary_min", "salary_max"]);
              }}
            >
              <SelectTrigger
                id="posting-salary-currency"
                ref={field.ref}
                className="w-full bg-card shadow-none data-[size=default]:h-11"
                aria-invalid={!!error}
                aria-describedby={
                  [hintId, error && "posting-salary-currency-error"]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onBlur={field.onBlur}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                {salaryCurrencies.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldErrorText id="posting-salary-currency" error={error} />
          </div>
        )}
      />
      <SalaryAmountField
        id="posting-salary-min"
        name="salary_min"
        label={t("salaryMin")}
        example={salaryExamples[currency].min}
        control={control}
        disabled={disabled}
      />
      <SalaryAmountField
        id="posting-salary-max"
        name="salary_max"
        label={t("salaryMax")}
        example={salaryExamples[currency].max}
        control={control}
        disabled={disabled}
        hintId={wide ? hintId : undefined}
      />
      {/* One line that is always there, tall enough for the longer text: the fields below never move. */}
      <p
        id={hintId}
        aria-live="polite"
        className={cn(
          "-mt-2 flex min-h-8 items-start gap-1.5 text-xs sm:col-span-3",
          wide ? "font-medium text-tone-sun" : "text-muted-foreground",
        )}
      >
        {wide && (
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
        )}
        {wide ? t("salaryWideHint") : t("salaryCurrencyHint")}
      </p>
    </div>
  );
}

function SalaryAmountField({
  id,
  name,
  label,
  example,
  control,
  disabled,
  hintId,
}: {
  id: string;
  name: "salary_min" | "salary_max";
  label: string;
  example: number;
  control: FormControl;
  disabled: boolean;
  hintId?: string;
}) {
  const t = useTranslations("recruiter.postings.form.details");
  const fmt = useFormatters();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState: { error } }) => (
        <div className="space-y-2">
          <label
            htmlFor={id}
            className={cn("text-sm font-medium", requiredStar)}
          >
            {label}
          </label>
          <SalaryAmountInput
            id={id}
            name={field.name}
            ref={field.ref}
            value={field.value}
            onValueChange={field.onChange}
            onBlur={field.onBlur}
            disabled={disabled}
            placeholder={t("salaryPlaceholder", {
              amount: fmt.number(example),
            })}
            aria-invalid={!!error}
            aria-describedby={
              [hintId, error && `${id}-error`].filter(Boolean).join(" ") ||
              undefined
            }
            className="h-11 tabular-nums"
          />
          <FieldErrorText id={id} error={error} />
        </div>
      )}
    />
  );
}

function RowSelect({
  id,
  label,
  control,
  name,
  disabled,
  options,
}: {
  id: string;
  label: string;
  control: FormControl;
  name: `requirements.${number}.target` | `requirements.${number}.type`;
  disabled: boolean;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Select
            value={field.value}
            disabled={disabled}
            onValueChange={field.onChange}
          >
            <SelectTrigger
              id={id}
              className="w-full bg-card shadow-none data-[size=default]:h-11"
              onBlur={field.onBlur}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
    </div>
  );
}

function PickerField({
  id,
  label,
  placeholder,
  control,
  name,
  error,
  disabled,
  loading,
  failed,
  onRetry,
  options,
  current,
  emptyText,
  hint,
  action,
}: {
  id: string;
  label: string;
  placeholder: string;
  control: FormControl;
  name: "required_avatar_id" | "required_voice_id";
  error?: FieldError;
  disabled: boolean;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  options: SearchSelectOption[];
  current: { id: string; name: string | null } | null;
  emptyText: ReactNode;
  hint?: ReactNode;
  /** Rendered beside the select with the chosen value, for example a voice sample button. */
  action?: (value: string | undefined) => ReactNode;
}) {
  const t = useTranslations("recruiter.postings.form.picker");
  const tCommon = useTranslations("common");
  // A saved choice that is no longer listed (e.g. a voice deactivated since) still shows, and the
  // backend accepts it unchanged.
  const all =
    current && !options.some((option) => option.value === current.id)
      ? [
          ...options,
          {
            value: current.id,
            label: t("unavailable", { name: current.name ?? t("unnamed") }),
          },
        ]
      : options;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className={cn("text-sm font-medium", requiredStar)}>
        {label}
      </label>
      {loading ? (
        <div role="status">
          <Skeleton className="h-11 rounded-md" />
          <span className="sr-only">{t("loading")}</span>
        </div>
      ) : failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-destructive">{t("error")}</span>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-full px-4"
            onClick={onRetry}
          >
            {tCommon("actions.tryAgain")}
          </Button>
        </div>
      ) : all.length === 0 ? (
        <p
          id={`${id}-hint`}
          className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground"
        >
          {emptyText}
        </p>
      ) : (
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <SearchSelect
                  id={id}
                  value={field.value || undefined}
                  disabled={disabled}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  options={all}
                  placeholder={placeholder}
                  searchPlaceholder={t("search")}
                  emptyText={t("noMatch")}
                  invalid={!!error}
                  describedBy={error ? `${id}-error` : undefined}
                />
              </div>
              {action?.(field.value || undefined)}
            </div>
          )}
        />
      )}
      {hint && !loading && !failed && all.length > 0 && (
        <p className="text-xs text-muted-foreground">{hint}</p>
      )}
      <FieldErrorText id={id} error={error} />
    </div>
  );
}

// Opens in a new tab so the posting draft stays as it is.
function StudioLink({ children }: { children: ReactNode }) {
  const tCommon = useTranslations("common");
  return (
    <Link
      href={routes.avatarStudio}
      target="_blank"
      rel="noopener"
      className="font-medium text-foreground underline underline-offset-4"
    >
      {children}
      <span className="sr-only"> {tCommon("labels.opensInNewTab")}</span>
    </Link>
  );
}

const studioLink = (chunks: ReactNode) => <StudioLink>{chunks}</StudioLink>;

// Shows the saved seniority and requirements: they are what the question bank was built from.
function LockedRequirements({ posting }: { posting?: JobPosting }) {
  const t = useTranslations("recruiter.postings.form.locked");
  const tp = useTranslations("recruiter.postings");
  if (!posting) return null;
  return (
    <div className="space-y-3">
      <Notice tone="locked">
        <p>
          {t("notice")}{" "}
          <Link
            href={routes.recruiter.jobPostingQuestions(posting.id)}
            className="font-medium underline underline-offset-4"
          >
            {t("open")}
          </Link>
        </p>
      </Notice>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
        <dt className="text-muted-foreground">{t("seniority")}</dt>
        <dd className="font-medium">
          {levelLabel(tp, posting.seniority_level)}
        </dd>
        {posting.refinement_note && (
          <>
            <dt className="text-muted-foreground">{t("refinementNote")}</dt>
            <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {posting.refinement_note}
            </dd>
          </>
        )}
      </dl>
      <ul className="divide-y rounded-lg border text-sm">
        {posting.requirements.map((row) => (
          <li
            key={`${row.name}-${row.target}`}
            className="flex flex-wrap justify-between gap-2 px-3 py-2.5"
          >
            <span className="font-medium [overflow-wrap:anywhere]">
              {row.name}
            </span>
            <span className="text-muted-foreground">
              {tp("requirementMeta", {
                kind: tp(`target.${row.target}`),
                priority: tp(`priority.${row.type}`),
              })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { FormSection };

// One part of the posting: what it is for on the left, its fields on the right. On a phone the
// description sits above the fields.
function FormSection({
  id,
  step,
  title,
  description,
  contentClassName,
  children,
}: {
  id?: string;
  step?: string;
  title: string;
  description?: ReactNode;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="grid scroll-mt-6 gap-x-8 gap-y-4 border-t border-border/70 py-7 first:border-t-0 first:pt-0 lg:grid-cols-[minmax(0,15.5rem)_minmax(0,1fr)]"
    >
      <div className="space-y-1.5 lg:pt-1">
        <div className="flex items-center gap-2">
          {step && (
            <span className="inline-flex h-5 items-center rounded-md bg-rolecue-brand/10 px-1.5 text-xs font-semibold tracking-wide text-rolecue-brand tabular-nums">
              {step}
            </span>
          )}
          <h2 className="text-xl leading-tight font-bold text-foreground">
            {title}
          </h2>
        </div>
        {description && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      <div
        className={cn(
          "min-w-0 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-5 sm:p-6",
          contentClassName,
        )}
      >
        {children}
      </div>
    </section>
  );
}

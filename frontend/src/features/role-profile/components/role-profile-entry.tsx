"use client";
import { ErrorState } from "@/components/ui/error-state";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { ArrowRight, FileText, LoaderCircle, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { Textarea } from "@/components/ui/textarea";
import { routes } from "@/config/routes";
import {
  getJobBoardPosting,
  jobBoardKeys,
} from "@/features/job-board/api/job-board";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  analyzeRoleProfile,
  completePDFUpload,
  createPDFUpload,
  createRoleProfile,
  getRoleProfile,
  roleProfileKeys,
  uploadPDF,
} from "../api/requests";
import { normalizeRoleText } from "../lib/role-text";
import {
  createEntrySchema,
  ENTRY_MIN,
  type EntryValues,
} from "../schemas/role-entry-schema";
import type { RoleProfile } from "../schemas/role-profile-schema";
import type { UploadTicket } from "../schemas/upload-schema";
import { DocumentUploadPanel } from "./document-upload-panel";
import { RoleProfileSteps } from "./role-profile-steps";
import { useRoleError } from "../lib/use-role-error";
import { useFieldMessages } from "@/lib/i18n/use-api-error-message";
import { readApiError } from "@/lib/i18n/api-errors";
import { applyFieldMessages } from "@/lib/forms/server-field-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { PageHeader } from "@/components/layout/page-header";

export function RoleProfileEntry({
  forPractice = false,
  jobId,
}: {
  /** Opened from the practice wizard, which the new Role Profile leads back into. */
  forPractice?: boolean;
  /** A posting on the Job Board whose description fills the text box. */
  jobId?: string;
}) {
  const t = useTranslations("candidate.roleProfiles");
  const roleError = useRoleError();
  const fmt = useFormatters();
  const user = useSessionUser();
  const router = useRouter();
  const cache = useQueryClient();
  const [mode, setMode] = useState<"text" | "pdf">("text");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [phase, setPhase] = useState<"upload" | "reading" | "analysis" | null>(
    null,
  );
  const abort = useRef<AbortController | null>(null);
  const pdfSubmission = useRef<{
    file: File;
    ticket?: UploadTicket;
    uploaded: boolean;
    id?: string;
  } | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const textSubmission = useRef<{ text: string; id: string } | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const entrySchema = useMemo(
    () => createEntrySchema((key, values) => t(`validation.${key}`, values)),
    [t],
  );
  const form = useForm<EntryValues>({
    resolver: zodResolver(entrySchema),
    defaultValues: { rawText: "" },
  });
  const rawText = useWatch({ control: form.control, name: "rawText" });
  const length = [...normalizeRoleText(rawText ?? "")].length;
  const job = useQuery({
    queryKey: jobBoardKeys.detail(user.id, jobId ?? ""),
    queryFn: ({ signal }) => getJobBoardPosting(jobId ?? "", signal),
    enabled: z.uuid().safeParse(jobId).success,
    retry: false,
  });
  const jobText = job.data
    ? `${job.data.title}\n\n${job.data.raw_text}`
    : undefined;
  const { setValue, getValues } = form;
  useEffect(() => {
    // Only an empty box is filled: what somebody has typed is theirs.
    if (jobText && !getValues("rawText")) setValue("rawText", jobText);
  }, [jobText, getValues, setValue]);
  const mutation = useMutation({
    mutationFn: async (values: EntryValues | File) => {
      const controller = new AbortController();
      abort.current = controller;
      try {
        let draft: RoleProfile;
        if (values instanceof File) {
          if (pdfSubmission.current?.file !== values)
            pdfSubmission.current = {
              file: values,
              uploaded: false,
            };
          const current = pdfSubmission.current;
          if (!current) throw new Error("Submission unavailable");
          if (current.id)
            draft = await getRoleProfile(current.id, controller.signal);
          else {
            if (
              current.ticket &&
              Date.parse(current.ticket.request.ExpiresAt) <= Date.now()
            ) {
              current.ticket = undefined;
              current.uploaded = false;
            }
            setPhase("upload");
            setProgress(0);
            current.ticket ??= await createPDFUpload(values, controller.signal);
            if (!current.uploaded) {
              await uploadPDF(
                current.ticket,
                values,
                controller.signal,
                setProgress,
              );
              current.uploaded = true;
            }
            setPhase("reading");
            setProgress(null);
            draft = await completePDFUpload(
              current.ticket.uploadId,
              controller.signal,
            );
            current.id = draft.id;
          }
        } else {
          const { rawText } = values;
          const text = normalizeRoleText(rawText);
          draft =
            textSubmission.current?.text === text
              ? await getRoleProfile(
                  textSubmission.current.id,
                  controller.signal,
                )
              : await createRoleProfile(rawText);
          textSubmission.current = { text, id: draft.id };
        }
        setDraftId(draft.id);
        cache.setQueryData(roleProfileKeys.detail(user.id, draft.id), draft);
        setPhase("analysis");
        const reviewed = await analyzeRoleProfile(draft.id, controller.signal);
        cache.setQueryData(roleProfileKeys.detail(user.id, draft.id), reviewed);
        return reviewed;
      } finally {
        if (abort.current === controller) abort.current = null;
        setPhase(null);
        setProgress(null);
      }
    },
    onSuccess: (profile) => {
      void cache.invalidateQueries({
        queryKey: roleProfileKeys.lists(user.id),
      });
      router.push(
        forPractice
          ? routes.roleProfiles.detailForPractice(profile.id)
          : routes.roleProfiles.detail(profile.id),
      );
    },
    onError: (error) => {
      // The server removed the draft of a text it refuses, so the next try starts a new one.
      const { code } = readApiError(error);
      if (code === "NOT_A_JOB_DESCRIPTION" || code === "UNSUPPORTED_ROLE") {
        textSubmission.current = null;
        pdfSubmission.current = null;
        setDraftId(null);
      }
      void cache.invalidateQueries({
        queryKey: roleProfileKeys.lists(user.id),
      });
    },
  });
  const fieldMessages = useFieldMessages();
  // A refused JD text goes under the text box; a refused PDF has no field here, so it keeps the banner.
  const serverFields = useMemo(
    () =>
      mutation.error && !(mutation.variables instanceof File)
        ? fieldMessages(mutation.error, {
            name: ({ field }) =>
              field === "raw_text" || field === "rawText" ? "rawText" : null,
          })
        : [],
    [mutation.error, mutation.variables, fieldMessages],
  );
  const { setError } = form;
  useEffect(() => {
    applyFieldMessages(setError, serverFields);
  }, [serverFields, setError]);
  const busy = form.formState.isSubmitting || mutation.isPending;
  const currentPhase = phase ?? "analysis";
  return (
    <section className="w-full space-y-7">
      <PageHeader
        back={{ href: routes.roleProfiles.root, label: t("entry.back") }}
        title={t("entry.heading")}
      />
      <RoleProfileSteps current="input" />
      <form
        onSubmit={(event) => {
          if (mode === "pdf") {
            event.preventDefault();
            if (file) mutation.mutate(file);
          } else
            void form.handleSubmit((values) => mutation.mutate(values))(event);
        }}
        className="min-w-0 rounded-3xl bg-card shadow-card ring-1 ring-border/70"
      >
        <fieldset disabled={busy} className="min-w-0 p-4 sm:p-6">
          <SlidingTabs
            variant="pill"
            value={mode}
            onValueChange={(value) => {
              if (value === "text" || value === "pdf") {
                setMode(value);
                mutation.reset();
                setDraftId(null);
              }
            }}
            aria-label={t("entry.sourceLabel")}
            className="gap-5"
            listClassName="h-auto! w-full items-stretch rounded-2xl bg-muted/70 p-1 sm:w-fit"
            triggerClassName="h-auto min-h-11 min-w-0 rounded-xl px-2.5 whitespace-normal data-active:text-rolecue-brand motion-reduce:transition-none sm:flex-none sm:px-4 sm:whitespace-nowrap [&>span[aria-hidden=true]]:rounded-xl"
            tabs={[
              {
                value: "text",
                label: (
                  <>
                    <FileText aria-hidden="true" /> {t("entry.textTab")}
                  </>
                ),
                disabled: busy,
                content: (
                  <>
                    <label
                      htmlFor="role-text"
                      className="text-sm font-semibold"
                    >
                      {t("entry.textLabel")}
                    </label>
                    <Textarea
                      id="role-text"
                      {...form.register("rawText")}
                      rows={14}
                      aria-invalid={Boolean(form.formState.errors.rawText)}
                      aria-describedby="role-text-help role-text-error"
                      placeholder={
                        job.isLoading
                          ? t("entry.loadingJob")
                          : t("entry.placeholder")
                      }
                      className="mt-2 min-h-80 resize-y rounded-2xl bg-muted/30 px-4 py-3 leading-relaxed"
                    />
                    <div
                      id="role-text-help"
                      className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"
                    >
                      {/* The limit speaks up only while the text is too short; the counter shows the other end. */}
                      <span>
                        {length > 0 &&
                          length < ENTRY_MIN &&
                          t("entry.tooShort", { count: ENTRY_MIN - length })}
                      </span>
                      <span className="tabular-nums">
                        {t("entry.counter", { count: fmt.number(length) })}
                      </span>
                    </div>
                    <p
                      id="role-text-error"
                      role={form.formState.errors.rawText ? "alert" : undefined}
                      className="mt-2 text-sm text-destructive"
                    >
                      {form.formState.errors.rawText?.message}
                    </p>
                  </>
                ),
              },
              {
                value: "pdf",
                label: (
                  <>
                    <Upload aria-hidden="true" /> {t("entry.pdfTab")}
                  </>
                ),
                disabled: busy,
                content: (
                  <DocumentUploadPanel
                    file={file}
                    disabled={busy}
                    progress={progress}
                    onChange={(next) => {
                      setFile(next);
                      pdfSubmission.current = null;
                      mutation.reset();
                      setDraftId(null);
                    }}
                  />
                ),
              },
            ]}
          />
        </fieldset>
        <div className="grid gap-3 border-t p-4 sm:px-6">
          {/* The button shows the step; this only says it to a screen reader. */}
          <p role="status" className="sr-only">
            {busy ? t(`entry.phase.${currentPhase}.status`) : null}
          </p>
          {mutation.error && serverFields.length === 0 && (
            <ErrorState
              variant="compact"
              // A refused JD is an answer, not a fault of the app.
              title={
                ["NOT_A_JOB_DESCRIPTION", "UNSUPPORTED_ROLE"].includes(
                  readApiError(mutation.error).code ?? "",
                )
                  ? t("entry.refusedTitle")
                  : undefined
              }
              description={roleError(mutation.error)}
            >
              {draftId && (
                <Link
                  href={routes.roleProfiles.detail(draftId)}
                  className="mt-2 inline-flex min-h-11 items-center rounded-md px-1 font-medium text-rolecue-brand underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {t("entry.draftLink")}
                </Link>
              )}
            </ErrorState>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
              {busy && mode === "pdf" && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 px-4 py-2 whitespace-normal"
                  onClick={() => abort.current?.abort()}
                >
                  {t("entry.cancel")}
                </Button>
              )}
              <div className="flex flex-col items-end gap-1.5">
                <Button
                  type="submit"
                  disabled={busy || (mode === "pdf" && !file)}
                  aria-describedby={
                    mode === "pdf" && !file ? "role-entry-pdf-hint" : undefined
                  }
                  className="h-auto min-h-11 gap-2 px-4 py-2 font-semibold whitespace-normal shadow-sm"
                >
                  {busy && (
                    <LoaderCircle
                      className="size-4 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {busy
                    ? t(`entry.phase.${currentPhase}.action`)
                    : t("entry.submit")}
                  {!busy && (
                    <ArrowRight
                      className="motion-safe:transition-transform motion-safe:group-hover/button:translate-x-0.5"
                      aria-hidden="true"
                    />
                  )}
                </Button>
                {mode === "pdf" && !file && !busy && (
                  <p
                    id="role-entry-pdf-hint"
                    className="text-xs text-muted-foreground"
                  >
                    {t("entry.selectPdfHint")}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}

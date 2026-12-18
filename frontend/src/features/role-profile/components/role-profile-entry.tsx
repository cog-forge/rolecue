"use client";
import { ErrorState } from "@/components/ui/error-state";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  ScanText,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { Textarea } from "@/components/ui/textarea";
import { routes } from "@/config/routes";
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
  type EntryValues,
} from "../schemas/role-entry-schema";
import type { RoleProfile } from "../schemas/role-profile-schema";
import type { UploadTicket } from "../schemas/upload-schema";
import { DocumentUploadPanel } from "./document-upload-panel";
import { RoleAnalysisStatus } from "./role-analysis-status";
import { RoleProfileSteps } from "./role-profile-steps";
import { useRoleError } from "../lib/use-role-error";
import { useFieldMessages } from "@/lib/i18n/use-api-error-message";
import { applyFieldMessages } from "@/lib/forms/server-field-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";

const nextSteps = [
  { key: "save", icon: LockKeyhole },
  { key: "extract", icon: ScanText },
  { key: "review", icon: ListChecks },
] as const;

export function RoleProfileEntry({
  forPractice = false,
}: {
  /** Opened from the practice wizard, which the new Role Profile leads back into. */
  forPractice?: boolean;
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
    onError: () => {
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
    <section className="mx-auto w-full max-w-6xl space-y-7">
      <header className="space-y-3">
        <Link
          className="group inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          href={routes.roleProfiles.root}
        >
          <ArrowLeft
            className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-0.5"
            aria-hidden="true"
          />
          {t("entry.back")}
        </Link>
        <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {t("entry.heading")}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          {t("entry.description")}
        </p>
      </header>
      <RoleProfileSteps current="input" />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <form
          onSubmit={(event) => {
            if (mode === "pdf") {
              event.preventDefault();
              if (file) mutation.mutate(file);
            } else
              void form.handleSubmit((values) => mutation.mutate(values))(
                event,
              );
          }}
          className="min-w-0 rounded-3xl border bg-card shadow-xs"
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
                        rows={8}
                        aria-invalid={Boolean(form.formState.errors.rawText)}
                        aria-describedby="role-text-help role-text-error"
                        placeholder={t("entry.placeholder")}
                        className="mt-2 min-h-52 resize-y rounded-2xl bg-muted/30 px-4 py-3 leading-relaxed"
                      />
                      <div
                        id="role-text-help"
                        className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"
                      >
                        <span>{t("entry.help")}</span>
                        <span className="tabular-nums">
                          {t("entry.counter", {
                            count: fmt.number(
                              [...normalizeRoleText(rawText ?? "")].length,
                            ),
                          })}
                        </span>
                      </div>
                      <p
                        id="role-text-error"
                        role={
                          form.formState.errors.rawText ? "alert" : undefined
                        }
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
          <div className="grid gap-3 border-t p-4 sm:px-6 [&>[role=status]:empty]:absolute">
            <RoleAnalysisStatus>
              {busy ? t(`entry.phase.${currentPhase}.status`) : null}
            </RoleAnalysisStatus>
            {mutation.error && serverFields.length === 0 && (
              <ErrorState
                variant="compact"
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
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
                {t("entry.private")}
              </p>
              <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
                {busy && mode === "pdf" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-auto min-h-11 rounded-xl px-4 py-2 whitespace-normal"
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
                      mode === "pdf" && !file
                        ? "role-entry-pdf-hint"
                        : undefined
                    }
                    className="h-auto min-h-11 gap-2 rounded-xl px-4 py-2 font-semibold whitespace-normal shadow-sm"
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
        <aside className="rounded-3xl bg-rolecue-brand/5 p-5 sm:p-6">
          <h2 className="font-semibold tracking-tight">
            {t("entry.next.title")}
          </h2>
          <ul className="mt-4 space-y-4 text-sm leading-relaxed text-muted-foreground">
            {nextSteps.map(({ key, icon: Icon }) => (
              <li key={key} className="flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-rolecue-brand/9 text-rolecue-brand">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="self-center">{t(`entry.next.${key}`)}</span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}

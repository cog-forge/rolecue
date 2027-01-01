"use client";
import {
  allFieldsShown,
  applyFieldMessages,
  type FieldMessageOptions,
} from "@/lib/forms/server-field-errors";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { Check, X, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogHeader,
  DialogDescription,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { apiClient } from "@/lib/api/client";
import {
  useApiErrorMessage,
  useFieldMessages,
} from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";

const ai = "daily_ai_actions_limit";
const jobs = "max_active_job_postings";
const keys = z.enum([ai, jobs]);
type Key = z.infer<typeof keys>;
const max = { [ai]: 10000, [jobs]: 1000 };
const request = z.object({
  id: z.string(),
  key: keys,
  current: z.number(),
  requested: z.number(),
  reason: z.string(),
  created: z.coerce.date(),
  email: z.string().optional(),
  status: z.enum(["pending", "approved", "rejected"]),
  approved: z.number().optional(),
  note: z.string(),
});
type Item = z.infer<typeof request>;
const list = z.object({
  limits: z.partialRecord(keys, z.number()).optional(),
  requests: z.array(request),
});
const path = "/quota-requests";
const colors = {
  pending: "text-tone-sun",
  approved: "text-tone-mint",
  rejected: "text-destructive",
};

// The request's reason and the decision's note are both the form's text box.
const quotaFieldNames: FieldMessageOptions = {
  name: ({ field }) =>
    field === "value"
      ? "value"
      : field === "reason" || field === "note"
        ? "text"
        : null,
};
// The Admin's queue is a page of its own: each request gets a card with room to decide it.
export function LimitRequests() {
  const t = useTranslations("common.quota");
  return (
    <section className="w-full space-y-6">
      <PageHeader title={t("queue")} description={t("review")} />
      <Content admin initial={ai} />
    </section>
  );
}

export function QuotaDialog({ initial = ai }: { initial?: Key }) {
  const t = useTranslations("common.quota");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 text-brand-primary-ink"
        >
          <Gauge />
          {t("open")}
        </Button>
      </DialogTrigger>
      <DialogContent
        closeClassName="bg-brand-primary/10 text-brand-primary-ink"
        className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        {open && <Content admin={false} initial={initial} />}
      </DialogContent>
    </Dialog>
  );
}

function Content({ admin, initial }: { admin: boolean; initial: Key }) {
  const t = useTranslations("common.quota");
  const { id } = useSessionUser();
  const [key, select] = useState(initial);
  const { date } = useFormatters();
  const errorMessage = useApiErrorMessage();
  const url = admin ? "/admin" + path : path;
  const query = useQuery({
    queryKey: [url, id],
    queryFn: async ({ signal }) =>
      list.parse((await apiClient.get(url, { signal })).data.data),
    retry: false,
    refetchOnMount: "always",
  });
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError)
    return (
      <div role="alert">
        {errorMessage(query.error)}{" "}
        <Button onClick={() => void query.refetch()}>{t("retry")}</Button>
      </div>
    );
  const { limits, requests } = query.data;
  const current = limits?.[key];
  const pending = requests.some((r) => r.key === key && r.status === "pending");
  return (
    <div
      className={
        admin ? "grid min-w-0 gap-4 lg:grid-cols-2" : "min-w-0 space-y-4"
      }
    >
      {!admin && limits && (
        <>
          <div className="flex flex-wrap gap-2">
            {keys.options.map(
              (k) =>
                limits[k] !== undefined && (
                  <Button
                    key={k}
                    type="button"
                    aria-pressed={key === k}
                    className="min-h-11"
                    variant={key === k ? "default" : "outline"}
                    onClick={() => select(k)}
                  >
                    {t(k)} · {limits[k]}
                  </Button>
                ),
            )}
          </div>
          {current !== undefined &&
            (pending ? (
              <p role="status" className={colors.pending}>
                {t("waiting")}
              </p>
            ) : current >= max[key] ? (
              <p>{t("maximum")}</p>
            ) : (
              <QuotaForm key={key} quota={key} current={current} />
            ))}
          <h3 className="font-bold">{t("history")}</h3>
        </>
      )}
      {!requests.length && (
        <p role="status" className="text-sm text-muted-foreground">
          {t(admin ? "emptyQueue" : "empty")}
        </p>
      )}
      {requests.map((r) => (
        <article
          key={r.id}
          className={
            admin
              ? "space-y-3 rounded-2xl bg-card p-5 text-sm shadow-card ring-1 ring-border/70 [overflow-wrap:anywhere]"
              : "space-y-2 border-t pt-4 text-sm [overflow-wrap:anywhere]"
          }
        >
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{r.email ?? t(r.key)}</strong>
            <span className={colors[r.status]}>{t(r.status)}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {date(r.created, "localDateTime")}
          </p>
          <p className="flex flex-wrap items-center gap-2 font-medium tabular-nums">
            {admin && <span>{t(r.key)}</span>}
            <span className="rounded-full bg-brand-primary/10 px-3 py-1 text-base font-bold text-brand-primary-ink">
              {t("change", { current: r.current, value: r.requested })}
            </span>
          </p>
          <p className="whitespace-pre-wrap">{r.reason}</p>
          {r.approved && (
            <p className={colors.approved}>
              {t("granted", { value: r.approved })}
            </p>
          )}
          {r.note && (
            <p className="rounded-md bg-muted p-3">
              {t("note")} · {r.note}
            </p>
          )}
          {admin && <QuotaForm quota={r.key} current={r.current} item={r} />}
        </article>
      ))}
    </div>
  );
}

function QuotaForm({
  quota,
  current,
  item,
}: {
  quota: Key;
  current: number;
  item?: Item;
}) {
  const t = useTranslations("common.quota");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const fieldMessages = useFieldMessages();
  const {
    register,
    handleSubmit,
    getValues,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<{ value: number; text: string }>({
    defaultValues: { value: item?.requested, text: "" },
  });
  const save = useMutation({
    mutationFn: async ({
      approve,
      value,
      text,
    }: {
      approve: boolean;
      value: number;
      text: string;
    }) => {
      if (item)
        await apiClient.post("/admin" + path + "/" + item.id + "/decision", {
          approve,
          value: approve ? value : 0,
          note: text,
        });
      else await apiClient.post(path, { key: quota, value, reason: text });
    },
    onError: (error) =>
      applyFieldMessages(setError, fieldMessages(error, quotaFieldNames)),
    onSuccess: async () => {
      await cache.invalidateQueries({
        queryKey: [item ? "/admin" + path : path],
      });
      if (item)
        await cache.invalidateQueries({
          predicate: (q) => q.queryKey[1] === "admin-users",
        });
    },
  });
  // A decision cannot be undone, so it is read back before it is sent.
  const [decision, setDecision] = useState<{
    approve: boolean;
    value: number;
    text: string;
  } | null>(null);
  function submit(approve: boolean) {
    const { value, text } = getValues();
    const reason = text.trim();
    // The same rule as the server: at least 5 characters, with a letter.
    const reasonProblem =
      item && approve
        ? null
        : !reason
          ? t("required")
          : Array.from(reason).length < 5 || !/\p{L}/u.test(reason)
            ? t("reasonTooShort")
            : null;
    const valueProblem =
      approve &&
      (!Number.isInteger(value) || value <= current || value > max[quota])
        ? t("range", { min: current + 1, max: max[quota] })
        : null;
    // Both problems show at once; the focus goes to the first field of the form.
    clearErrors();
    if (reasonProblem)
      setError("text", { message: reasonProblem }, { shouldFocus: true });
    if (valueProblem)
      setError("value", { message: valueProblem }, { shouldFocus: true });
    if (reasonProblem || valueProblem) return;
    const next = { approve, value, text: reason };
    if (item) setDecision(next);
    else save.mutate(next);
  }
  return (
    <form
      noValidate
      className="space-y-3 text-sm"
      onSubmit={handleSubmit(() => submit(true))}
    >
      <label className="block space-y-1 font-medium">
        {t(item ? "grant" : "value")}
        <Input
          type="number"
          min={current + 1}
          max={max[quota]}
          {...register("value", { valueAsNumber: true })}
        />
      </label>
      {errors.value && (
        <p role="alert" className="text-destructive">
          {errors.value.message}
        </p>
      )}
      <label className="block space-y-1 font-medium">
        {t(item ? "reviewNote" : "reason")}
        <Textarea maxLength={500} {...register("text")} />
      </label>
      {errors.text && (
        <p role="alert" className="text-destructive">
          {errors.text.message}
        </p>
      )}
      {save.isError &&
        !allFieldsShown(
          save.error,
          fieldMessages(save.error, quotaFieldNames),
        ) && (
          <p role="alert" className="text-destructive">
            {errorMessage(save.error)}
          </p>
        )}
      <div className="flex flex-wrap justify-end gap-2">
        {item && (
          <Button
            type="button"
            variant="destructive"
            className="min-h-11"
            disabled={save.isPending}
            onClick={() => submit(false)}
          >
            <X />
            {t("reject")}
          </Button>
        )}
        <Button
          className="min-h-11"
          disabled={save.isPending || current >= max[quota]}
          type="submit"
        >
          <Check />
          {t(save.isPending ? "saving" : item ? "approve" : "send")}
        </Button>
      </div>
      {item && (
        <Dialog
          open={decision !== null}
          onOpenChange={(next) => !next && setDecision(null)}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {t(decision?.approve ? "confirmApprove" : "confirmReject")}
              </DialogTitle>
              <DialogDescription>
                {t(decision?.approve ? "approveSummary" : "rejectSummary", {
                  email: item.email ?? "",
                  limit: t(item.key),
                  current: item.current,
                  value: decision?.value ?? item.requested,
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => setDecision(null)}
              >
                {t("cancel")}
              </Button>
              <Button
                type="button"
                variant={decision?.approve ? "default" : "destructive"}
                className="min-h-11"
                onClick={() => {
                  if (decision) save.mutate(decision);
                  setDecision(null);
                }}
              >
                {t(decision?.approve ? "approve" : "reject")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </form>
  );
}

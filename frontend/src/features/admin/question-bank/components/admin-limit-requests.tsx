"use client";

import { useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { gooeyToast } from "goey-toast";
import { ArrowRight, Check, Inbox, X } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  adminDecideLimitRequest,
  adminLimitRequests,
  limitRequestKeys,
} from "@/features/recruiter/question-bank-v2/api/qbank2";
import type {
  LimitRequest,
  LimitRequestStatus,
} from "@/features/recruiter/question-bank-v2/api/types";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const FILTERS = ["pending", "approved", "rejected", "all"] as const;
type Filter = (typeof FILTERS)[number];

export const STATUS_TONE: Record<LimitRequestStatus, string> = {
  pending: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  approved: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  rejected: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  cancelled: "bg-muted text-muted-foreground",
};

// Recruiters ask for a higher Question Bank limit from their usage banner; the Admin decides here. Approving sets
// the account's override of the limit, so it applies at once; declining needs a reason the recruiter will see.
export function AdminLimitRequests() {
  const t = useTranslations("qbank.limitRequests");
  const [filter, setFilter] = useState<Filter>("pending");
  const [offset, setOffset] = useState(0);
  const [deciding, setDeciding] = useState<{
    request: LimitRequest;
    approve: boolean;
  } | null>(null);
  const status = filter === "all" ? "" : filter;
  const list = useQuery({
    queryKey: limitRequestKeys.admin(status, offset),
    queryFn: () => adminLimitRequests(status, offset, PAGE_SIZE),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.requests ?? [];
  const total = list.data?.total ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title={t("adminTitle")} description={t("adminDescription")} />
      <div
        role="group"
        aria-label={t("filter")}
        className="flex flex-wrap items-center gap-1.5"
      >
        {FILTERS.map((f) => (
          <Button
            key={f}
            type="button"
            size="sm"
            variant={filter === f ? "secondary" : "ghost"}
            aria-pressed={filter === f}
            className="h-9 cursor-pointer rounded-full px-4"
            onClick={() => {
              setFilter(f);
              setOffset(0);
            }}
          >
            {t(`filters.${f}`)}
          </Button>
        ))}
      </div>

      {list.isError ? (
        <ErrorState
          variant="inline"
          description={t("loadFailed")}
          onRetry={() => void list.refetch()}
          isRetrying={list.isFetching}
        />
      ) : list.isPending ? (
        <div className="space-y-2.5" aria-hidden>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-10 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
            <Inbox className="size-5" aria-hidden />
          </span>
          <p className="text-sm font-medium">{t(`empty.${filter}`)}</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <RequestRow
              key={r.id}
              request={r}
              onDecide={(approve) => setDeciding({ request: r, approve })}
            />
          ))}
        </ul>
      )}

      {total > PAGE_SIZE && (
        <DataTablePagination
          offset={offset}
          pageSize={PAGE_SIZE}
          total={total}
          disabled={list.isFetching}
          onPageChange={(p) => setOffset((p - 1) * PAGE_SIZE)}
          label={t("pagination")}
        />
      )}

      <DecisionDialog deciding={deciding} onClose={() => setDeciding(null)} />
    </div>
  );
}

export function StatusBadge({ status }: { status: LimitRequestStatus }) {
  const t = useTranslations("qbank.limitRequests.status");
  return (
    <Badge className={cn("border-0 font-medium", STATUS_TONE[status])}>
      {t(status)}
    </Badge>
  );
}

function RequestRow({
  request: r,
  onDecide,
}: {
  request: LimitRequest;
  onDecide: (approve: boolean) => void;
}) {
  const t = useTranslations("qbank.limitRequests");
  const fmt = useFormatters();
  const date = fmt.date(r.created_at, "calendarDay");
  return (
    <li className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {r.owner_name || r.owner_email}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {r.owner_email} · {date}
          </p>
        </div>
        <StatusBadge status={r.status} />
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-2 font-medium tabular-nums">
          {t("limitFrom", { n: r.current_limit })}
          <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
          <span className="text-brand-primary-ink">
            {r.status === "approved" && r.granted_value !== null
              ? r.granted_value
              : r.requested_value}
          </span>
        </span>
        {r.usage !== undefined && (
          <span className="text-muted-foreground tabular-nums">
            {t("inUse", { n: r.usage })}
          </span>
        )}
      </div>
      <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm whitespace-pre-line">
        {r.reason}
      </p>
      {r.decision_note && (
        <p className="text-sm text-muted-foreground">
          {t("note", { note: r.decision_note })}
        </p>
      )}
      {r.status === "pending" && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            className="cursor-pointer gap-1.5 border-rose-500/50 bg-rose-500/10 font-semibold text-rose-700 hover:bg-rose-600 hover:text-white dark:text-rose-300"
            onClick={() => onDecide(false)}
          >
            <X className="size-4" aria-hidden />
            {t("decline")}
          </Button>
          <Button
            className="cursor-pointer gap-1.5 bg-brand-primary font-semibold text-brand-primary-foreground hover:bg-brand-primary/90"
            onClick={() => onDecide(true)}
          >
            <Check className="size-4" aria-hidden />
            {t("approve")}
          </Button>
        </div>
      )}
    </li>
  );
}

function DecisionDialog({
  deciding,
  onClose,
}: {
  deciding: { request: LimitRequest; approve: boolean } | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!deciding} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {deciding && (
          <DecisionForm
            key={deciding.request.id + String(deciding.approve)}
            request={deciding.request}
            approve={deciding.approve}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DecisionForm({
  request,
  approve,
  onClose,
}: {
  request: LimitRequest;
  approve: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("qbank.limitRequests");
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [value, setValue] = useState(String(request.requested_value));
  const [note, setNote] = useState("");
  const granted = Number(value);
  const validValue = Number.isInteger(granted) && granted > 0;
  const canSubmit = approve ? validValue : note.trim().length > 0;
  const decide = useMutation({
    mutationFn: () =>
      adminDecideLimitRequest(request.id, {
        approve,
        granted_value: approve ? granted : undefined,
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ["admin-limit-requests"] });
      gooeyToast.success(t(approve ? "approved" : "declined"));
      onClose();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit && !decide.isPending) decide.mutate();
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle>
          {t(approve ? "approveTitle" : "declineTitle", {
            name: request.owner_name || request.owner_email || "",
          })}
        </DialogTitle>
        <DialogDescription>
          {t(approve ? "approveHint" : "declineHint")}
        </DialogDescription>
      </DialogHeader>
      {approve && (
        <div className="space-y-1.5">
          <Label htmlFor="lr-value">{t("grantedValue")}</Label>
          <Input
            id="lr-value"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("askedFor", { n: request.requested_value })}
          </p>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="lr-note">
          {approve ? t("noteOptional") : t("noteRequired")}
        </Label>
        <Textarea
          id="lr-note"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button
          type="submit"
          disabled={!canSubmit || decide.isPending}
          className={cn(
            "cursor-pointer",
            approve
              ? "bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
              : "bg-rose-600 text-white hover:bg-rose-500",
          )}
        >
          {t(approve ? "approve" : "decline")}
        </Button>
      </DialogFooter>
    </form>
  );
}

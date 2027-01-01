"use client";
import { useGuideText } from "@/features/rubrics/hooks/use-guide-text";
import { CreateButton } from "@/components/ui/create-button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

import { useDeferredValue, useEffect, useRef, useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Ellipsis,
  Eye,
  FileSearch,
  LoaderCircle,
  Lock,
  LockKeyhole,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardFooter,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  humanizeQuestionType,
  isStarterQuestionType,
} from "../utils/question-types";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { evaluationKeys } from "@/features/recruiter/evaluation/api/evaluation";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { readApiError } from "@/lib/i18n/api-errors";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { RubricForm } from "./rubric-form";
import { type Rubric, type RubricValues } from "../schemas/rubric-schema";
import {
  copyRubric,
  deleteRubric,
  getRubric,
  getRubricMetrics,
  listRubrics,
  rubricKeys,
  writeRubric,
} from "../api/rubrics";

export function RubricLibrary({
  role,
  sectionTabs,
}: {
  role: "admin" | "recruiter";
  sectionTabs?: React.ReactNode;
}) {
  const t = useTranslations("admin.rubrics");
  const guideText = useGuideText();
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const message = useApiErrorMessage();
  const [scope, setScope] = useState<"system" | "own" | "all">(
    role === "recruiter" ? "all" : "system",
  );
  const [status, setStatus] = useState("active");
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  // The server searches the whole library; the deferred value keeps typing smooth.
  const query = useDeferredValue(search.trim());
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const [confirm, setConfirm] = useState<{
    kind: "archive" | "delete";
    rubric: Rubric;
  } | null>(null);
  const [reapplyToken, setReapplyToken] = useState<string | null>(null);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (region.current) region.current.dataset.open = "true";
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const key = rubricKeys.all(user.id);
  const list = useQuery({
    queryKey: [...key, "list", scope, status, offset, query],
    queryFn: ({ signal }) =>
      listRubrics(scope, status, offset, signal, query || undefined),
    placeholderData: keepPreviousData,
    enabled: selected === null,
  });
  const detail = useQuery({
    queryKey: rubricKeys.detail(user.id, selected ?? ""),
    queryFn: ({ signal }) => getRubric(selected!, signal),
    enabled: selected !== null && selected !== "new",
    staleTime: 0,
  });
  const metrics = useQuery({
    queryKey: evaluationKeys.metrics(user.id),
    queryFn: ({ signal }) => getRubricMetrics(signal),
    enabled: selected !== null,
    staleTime: 10 * 60_000,
  });
  const [formRevision, setFormRevision] = useState(0);
  const save = useMutation({
    mutationFn: ({
      values,
      updatedAt,
    }: {
      values: RubricValues;
      updatedAt?: string;
    }) =>
      writeRubric({
        id: selected === "new" ? undefined : (selected ?? undefined),
        body: updatedAt
          ? { ...values, updated_at: reapplyToken ?? updatedAt }
          : values,
      }),
    onSuccess: () => {
      close();
      setScope(role === "admin" ? "system" : "own");
      setStatus("active");
      setOffset(0);
      setNotice(true);
      void cache.invalidateQueries({ queryKey: key });
    },
  });
  const action = useMutation({
    mutationFn: async ({
      kind,
      rubric,
    }: {
      kind: "copy" | "archive" | "delete";
      rubric: Rubric;
    }) => {
      if (kind === "copy") return copyRubric(rubric.id);
      if (kind === "delete") return deleteRubric(rubric.id);
      return writeRubric({
        id: rubric.id,
        body: { updated_at: rubric.updated_at, is_active: !rubric.is_active },
      });
    },
    onSuccess: (result, variables) => {
      setConfirm(null);
      setNotice(true);
      void cache.invalidateQueries({ queryKey: key });
      if (
        variables.kind === "copy" &&
        result &&
        (selected === null || selected === variables.rubric.id)
      ) {
        setScope(role === "admin" ? "system" : "own");
        cache.setQueryData(rubricKeys.detail(user.id, result.id), result);
        setSelected(result.id);
        setReapplyToken(null);
        save.reset();
      }
    },
  });
  const recover = useMutation<Rubric, Error, "reload" | "reapply">({
    mutationFn: () => getRubric(selected!),
    onSuccess: (latest, mode) => {
      if (mode === "reload") {
        cache.setQueryData(rubricKeys.detail(user.id, selected ?? ""), latest);
        setReapplyToken(null);
        setFormRevision((revision) => revision + 1);
      } else {
        setReapplyToken(latest.updated_at);
      }
      save.reset();
    },
  });
  function close() {
    setSelected(null);
    setReapplyToken(null);
    save.reset();
    recover.reset();
  }
  function open(id: string) {
    if (action.isPending) return;
    setNotice(false);
    setSelected(id);
    setReapplyToken(null);
    save.reset();
    action.reset();
  }
  useEffect(() => {
    heading.current?.focus();
  }, [selected]);
  function retryEditor() {
    if (selected && selected !== "new") void detail.refetch();
    void metrics.refetch();
  }
  const conflict = readApiError(save.error).code === "RUBRIC_STALE";
  const current = detail.data;
  const rows = list.data?.items ?? [];
  return (
    <div
      ref={region}
      data-open="false"
      className="t-panel-slide w-full space-y-7 pb-8"
    >
      <PageHeader
        titleRef={heading}
        tabs={sectionTabs}
        title={
          selected
            ? selected === "new"
              ? t("create")
              : t("rubricDetail")
            : t("title")
        }
        meta={
          !selected
            ? role === "admin"
              ? t("adminEyebrow")
              : t("recruiterEyebrow")
            : undefined
        }
        description={
          !selected
            ? role === "admin"
              ? t("adminDescription")
              : t("recruiterDescription")
            : undefined
        }
        actions={
          !selected && (
            <CreateButton
              label={t("create")}
              onClick={() => open("new")}
              disabled={action.isPending}
            />
          )
        }
      />
      {notice && (
        <Alert
          role="status"
          className="border-tone-mint/25 bg-[var(--rolecue-status-on-bg)] px-4 py-3 text-[var(--rolecue-status-on-ink)]"
        >
          <Check
            aria-hidden
            className="motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:duration-(--duration-fast)"
          />
          <AlertDescription className="text-inherit">
            {t("saved")}
          </AlertDescription>
        </Alert>
      )}
      {selected !== null ? (
        <>
          {(selected !== "new" && !detail.data && detail.isPending) ||
          (!metrics.data && metrics.isPending) ? (
            <div role="status" aria-label={t("loading")} className="space-y-4">
              <Skeleton className="h-52 rounded-2xl" />
              <Skeleton className="h-80 rounded-2xl" />
            </div>
          ) : (selected !== "new" && detail.error && !detail.data) ||
            (metrics.error && !metrics.data) ? (
            <ErrorState
              description={message(detail.error || metrics.error)}
              onRetry={retryEditor}
              retryLabel={t("retry")}
              onBack={close}
            />
          ) : (
            <>
              {current && (!current.can_manage || current.locked) && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand-secondary/60 px-4 py-2.5"
                >
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Lock
                      className="size-4 shrink-0 text-rolecue-brand"
                      aria-hidden
                    />
                    {current.can_manage
                      ? t("references", { count: current.reference_count ?? 0 })
                      : t("systemReadOnly")}
                  </p>
                  <Button
                    variant="outline"
                    className="h-9"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate({ kind: "copy", rubric: current })
                    }
                  >
                    <Copy aria-hidden />
                    {action.isPending ? t("saving") : t("copyEdit")}
                  </Button>
                </div>
              )}
              {action.error && (
                <p role="alert" className="text-sm text-destructive">
                  {message(action.error)}
                </p>
              )}
              {(detail.error || metrics.error) && (
                <ErrorState
                  description={message(detail.error || metrics.error)}
                  onRetry={retryEditor}
                  retryLabel={t("retry")}
                />
              )}
              <RubricForm
                key={`${selected}-${formRevision}`}
                rubric={selected === "new" ? null : (current ?? null)}
                metrics={metrics.data ?? []}
                pending={
                  save.isPending || recover.isPending || action.isPending
                }
                error={
                  save.error || recover.error
                    ? message(save.error || recover.error)
                    : null
                }
                conflict={conflict}
                onSave={(values, updatedAt) => {
                  save.mutate({ values, updatedAt });
                }}
                onClose={close}
                onReload={() => recover.mutate("reload")}
                onReapply={() => recover.mutate("reapply")}
              />
            </>
          )}
        </>
      ) : (
        <>
          <Card className="gap-0 py-0 [--card-spacing:--spacing(5)]">
            <CardHeader className="flex flex-wrap items-center justify-between gap-4 border-b bg-muted/30 py-4 sm:flex-row">
              {role === "recruiter" ? (
                <SlidingTabs
                  variant="pill"
                  value={scope}
                  onValueChange={(value) => {
                    setScope(
                      value === "own"
                        ? "own"
                        : value === "all"
                          ? "all"
                          : "system",
                    );
                    setOffset(0);
                    setSearch("");
                    setStatus("active");
                  }}
                  tabs={[
                    { value: "all", label: t("allScopes") },
                    { value: "system", label: t("system") },
                    { value: "own", label: t("own") },
                  ]}
                  listClassName="h-11"
                  triggerClassName="h-9"
                />
              ) : (
                <h2 className="font-bold">{t("system")}</h2>
              )}
              {list.data && (
                <Badge
                  variant="outline"
                  className="border-border bg-card px-3 py-1 text-muted-foreground tabular-nums"
                >
                  {t("count", { count: list.data.pagination.total })}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="px-0">
              <div className="flex flex-wrap gap-3 p-4 sm:p-5">
                <div className="relative min-w-48 flex-1">
                  <Search
                    aria-hidden
                    className="absolute top-3.5 left-3 size-4 text-muted-foreground"
                  />
                  <Input
                    aria-label={t("search")}
                    placeholder={t("search")}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setOffset(0);
                    }}
                    className="h-11 pl-9"
                  />
                </div>
                {(role === "admin" || scope !== "system") && (
                  <Select
                    value={status}
                    onValueChange={(value) => {
                      setStatus(value);
                      setOffset(0);
                    }}
                  >
                    <SelectTrigger
                      aria-label={t("status")}
                      className="h-11 w-full bg-card data-[size=default]:h-11 sm:w-auto sm:min-w-40"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent
                      position="popper"
                      className="motion-reduce:animate-none! motion-reduce:transition-none!"
                    >
                      <SelectItem value="active">{t("active")}</SelectItem>
                      <SelectItem value="archived">{t("archived")}</SelectItem>
                      <SelectItem value="all">{t("all")}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
              {action.error && confirm === null && (
                <div className="px-4 pb-4 sm:px-5">
                  <ErrorState
                    variant="compact"
                    description={message(action.error)}
                    onRetry={() => {
                      action.reset();
                      void list.refetch();
                    }}
                    retryLabel={t("retry")}
                  />
                </div>
              )}
              {list.isPending ? (
                <div
                  role="status"
                  aria-label={t("loading")}
                  className="space-y-4 p-5"
                >
                  {[1, 2, 3].map((n) => (
                    <Skeleton key={n} className="h-28 rounded-xl" />
                  ))}
                </div>
              ) : list.error ? (
                <div className="p-4 sm:p-5">
                  <ErrorState
                    description={message(list.error)}
                    onRetry={() => {
                      action.reset();
                      void list.refetch();
                    }}
                    isRetrying={list.isFetching}
                    retryLabel={t("retry")}
                  />
                </div>
              ) : !rows.length ? (
                <EmptyState
                  icons={[FileSearch]}
                  title={search ? t("noResults") : t("empty")}
                  description={search ? t("searchHelp") : t("emptyHelp")}
                  action={{
                    label: search ? t("clearSearch") : t("create"),
                    onClick: () => (search ? setSearch("") : open("new")),
                    variant: "outline",
                  }}
                />
              ) : (
                <ul className="divide-y">
                  {rows.map((r) => (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-muted/30 motion-reduce:transition-none sm:px-6"
                    >
                      <div className="min-w-0 flex-1 basis-64 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="link"
                            className="h-auto min-h-6 max-w-full justify-start p-0 text-left text-[15px] font-semibold whitespace-normal text-foreground hover:text-rolecue-brand"
                            onClick={() => open(r.id)}
                            disabled={action.isPending}
                          >
                            {guideText.name(r.name)}
                          </Button>
                          {r.locked && (
                            <Badge
                              variant="outline"
                              title={t("lockedReason", {
                                count: r.reference_count ?? 0,
                              })}
                              className="border-tone-sun/25 bg-tone-sun-soft text-tone-sun"
                            >
                              <LockKeyhole
                                aria-hidden
                                className="mr-1 size-3"
                              />
                              {t("locked")}
                            </Badge>
                          )}
                          {r.is_active && !r.locked && (
                            <Badge
                              variant="outline"
                              className="border-tone-mint/25 bg-[var(--rolecue-status-on-bg)] text-[var(--rolecue-status-on-ink)]"
                            >
                              <Check aria-hidden className="mr-1 size-3" />
                              {t("active")}
                            </Badge>
                          )}
                          {!r.is_active && (
                            <Badge variant="outline">
                              <Archive aria-hidden className="mr-1 size-3" />
                              {t("archived")}
                            </Badge>
                          )}
                        </div>
                        <p className="line-clamp-1 text-sm text-muted-foreground">
                          {guideText.description(r.name, r.description)}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="inline-flex max-w-full items-center rounded-full border border-transparent bg-brand-secondary px-2.5 py-0.5 font-medium text-brand-secondary-foreground break-all">
                            {isStarterQuestionType(r.question_type)
                              ? t(`types.${r.question_type}.label`)
                              : humanizeQuestionType(r.question_type)}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-border/80 bg-muted/40 px-2.5 py-0.5 font-medium text-foreground/90 tabular-nums">
                            {t("criterionCount", { count: r.criteria_count })}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-border/80 bg-muted/40 px-2.5 py-0.5 font-semibold text-foreground/90 tabular-nums">
                            {t("pointCount", { count: r.max_points })}
                          </span>
                          <span className="text-muted-foreground tabular-nums">
                            {fmt.date(r.updated_at, "calendarDay")}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="outline"
                              className="size-11 cursor-pointer"
                              disabled={action.isPending}
                              aria-label={`${t("more")}: ${r.name}`}
                              title={t("more")}
                            >
                              <Ellipsis aria-hidden className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem
                              className="cursor-pointer"
                              onSelect={() => open(r.id)}
                            >
                              {r.can_manage && !r.locked ? (
                                <Pencil aria-hidden className="size-4" />
                              ) : (
                                <Eye aria-hidden className="size-4" />
                              )}
                              {r.can_manage && !r.locked
                                ? t("edit")
                                : t("view")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="cursor-pointer"
                              onSelect={() =>
                                action.mutate({ kind: "copy", rubric: r })
                              }
                            >
                              <Copy aria-hidden className="size-4" />
                              {t("copy")}
                            </DropdownMenuItem>
                            {r.can_manage && (
                              <>
                                <DropdownMenuItem
                                  className="cursor-pointer"
                                  onSelect={() => {
                                    action.reset();
                                    setConfirm({ kind: "archive", rubric: r });
                                  }}
                                >
                                  <Archive aria-hidden className="size-4" />
                                  {r.is_active ? t("archive") : t("restore")}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  variant="destructive"
                                  className="cursor-pointer"
                                  disabled={r.locked}
                                  title={
                                    r.locked
                                      ? t("lockedReason", {
                                          count: r.reference_count ?? 0,
                                        })
                                      : undefined
                                  }
                                  onSelect={() => {
                                    action.reset();
                                    setConfirm({ kind: "delete", rubric: r });
                                  }}
                                >
                                  <Trash2 aria-hidden className="size-4" />
                                  {t("delete")}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
            <CardFooter className="flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="sr-only">{t("pageSearch")}</p>
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  className="size-11"
                  aria-label={t("previous")}
                  title={t("previous")}
                  disabled={offset === 0 || list.isFetching}
                  onClick={() => setOffset((n) => Math.max(0, n - 20))}
                >
                  <ArrowLeft aria-hidden />
                </Button>
                <span className="text-sm tabular-nums">
                  {Math.floor(offset / 20) + 1}
                </span>
                <Button
                  variant="outline"
                  className="size-11"
                  aria-label={t("next")}
                  title={t("next")}
                  disabled={
                    offset + 20 >= (list.data?.pagination.total ?? 0) ||
                    list.isFetching
                  }
                  onClick={() => setOffset((n) => n + 20)}
                >
                  <ArrowRight aria-hidden />
                </Button>
              </div>
            </CardFooter>
          </Card>
          <p className="sr-only">{t("libraryHelp")}</p>
        </>
      )}
      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open && !action.isPending) {
            // An old failure must not greet the next dialog.
            action.reset();
            setConfirm(null);
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="gap-6 rounded-2xl p-7 sm:max-w-sm"
        >
          <DialogHeader className="items-center gap-4 text-center">
            <div
              className={cn(
                "flex size-14 items-center justify-center rounded-full ring-1",
                confirm?.kind === "delete"
                  ? "bg-destructive/12 text-destructive ring-destructive/25"
                  : confirm?.rubric.is_active
                    ? "bg-tone-sun-soft text-tone-sun ring-tone-sun/25"
                    : "bg-tone-mint-soft text-tone-mint ring-tone-mint/25",
              )}
            >
              {confirm?.kind === "delete" ? (
                <Trash2 className="size-6" aria-hidden />
              ) : confirm?.rubric.is_active ? (
                <Archive className="size-6" aria-hidden />
              ) : (
                <ArchiveRestore className="size-6" aria-hidden />
              )}
            </div>
            <div className="space-y-2">
              <DialogTitle className="text-lg leading-snug font-semibold">
                {confirm?.kind === "delete"
                  ? t("deleteTitle")
                  : confirm?.rubric.is_active
                    ? t("archiveTitle")
                    : t("restore")}
              </DialogTitle>
              <p className="mx-auto max-w-full truncate rounded-full bg-muted px-3 py-1 text-sm font-medium">
                {confirm?.rubric.name}
              </p>
              <DialogDescription className="text-sm leading-relaxed">
                {confirm?.kind === "delete"
                  ? t("deleteHelp")
                  : confirm?.rubric.is_active
                    ? t("archiveHelp")
                    : t("restoreHelp")}
              </DialogDescription>
            </div>
          </DialogHeader>
          {action.error && (
            <p role="alert" className="text-center text-sm text-destructive">
              {message(action.error)}
            </p>
          )}
          <DialogFooter className="mx-0 mb-0 grid grid-cols-2 gap-3 border-0 bg-transparent p-0">
            <Button
              variant="outline"
              className="h-11 w-full rounded-full"
              disabled={action.isPending}
              onClick={() => {
                action.reset();
                setConfirm(null);
              }}
            >
              {t("cancel")}
            </Button>
            <Button
              variant={confirm?.kind === "delete" ? "destructive" : "default"}
              className="h-11 w-full rounded-full"
              disabled={action.isPending}
              aria-busy={action.isPending}
              onClick={() => {
                if (confirm) action.mutate(confirm);
              }}
            >
              {action.isPending && (
                <LoaderCircle
                  aria-hidden
                  className="size-4 motion-safe:animate-spin"
                />
              )}
              {action.isPending ? t("saving") : t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

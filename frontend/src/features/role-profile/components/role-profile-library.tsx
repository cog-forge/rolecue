"use client";

import { ShakeButton } from "@/components/ui/shake-button";
import { CreateButton } from "@/components/ui/create-button";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton-presets";
import { ErrorState } from "@/components/ui/error-state";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  FileText,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { DataTableColumn } from "@/components/data-table/data-table";
import {
  DataPanel,
  PanelPagination,
  PanelTable,
} from "@/components/data-table/data-panel";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  deleteRoleProfile,
  listRoleProfiles,
  listRoleProfilesForSearch,
  ROLE_PROFILES_PAGE_SIZE,
  roleProfileKeys,
} from "../api/requests";
import { statusSchema, type RoleSummary } from "../schemas/role-profile-schema";
import { seniorityLabel, statusLabel } from "../lib/labels";
import { useRoleError } from "../lib/use-role-error";
import { RoleProfileStatus } from "./role-profile-status";
import { useFormatters } from "@/lib/i18n/use-formatters";

function normalizeSearch(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d");
}

export function RoleProfileLibrary() {
  const t = useTranslations("candidate.roleProfiles");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const roleError = useRoleError();
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<RoleSummary["status"] | "all">("all");
  const [selected, setSelected] = useState<RoleSummary | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const createLink = useRef<HTMLAnchorElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const term = normalizeSearch(search.trim());
  const filtered = term !== "" || status !== "all";
  const query = useQuery({
    queryKey: roleProfileKeys.list(user.id, offset),
    queryFn: ({ signal }) => listRoleProfiles(offset, signal),
    enabled: !filtered,
    refetchOnMount: "always",
    retry: false,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === user.id ? previous : undefined,
  });
  const searchQuery = useQuery({
    queryKey: roleProfileKeys.search(user.id),
    queryFn: ({ signal }) => listRoleProfilesForSearch(signal),
    enabled: filtered,
    retry: false,
  });
  const results = filtered ? searchQuery : query;
  const matches = filtered
    ? (searchQuery.data ?? []).filter(
        (profile) =>
          (status === "all" || profile.status === status) &&
          normalizeSearch(profile.title).includes(term),
      )
    : [];
  const total = filtered ? matches.length : (query.data?.pagination.total ?? 0);
  const lastOffset =
    Math.max(0, Math.ceil(total / ROLE_PROFILES_PAGE_SIZE) - 1) *
    ROLE_PROFILES_PAGE_SIZE;
  const visibleOffset = filtered
    ? Math.min(offset, lastOffset)
    : (query.data?.pagination.offset ?? offset);
  const rows = filtered
    ? matches.slice(visibleOffset, visibleOffset + ROLE_PROFILES_PAGE_SIZE)
    : (query.data?.items ?? []);
  const loading = results.isPending || results.isPlaceholderData;
  const remove = useMutation({
    mutationFn: deleteRoleProfile,
    onSuccess: async (_, id) => {
      // The opener disappears when the list refetches; restore focus to a stable action.
      deleteTrigger.current = null;
      setSelected(null);
      if (visibleOffset > 0 && rows.length === 1)
        setOffset(visibleOffset - ROLE_PROFILES_PAGE_SIZE);
      cache.removeQueries({ queryKey: roleProfileKeys.detail(user.id, id) });
      await cache.invalidateQueries({
        queryKey: roleProfileKeys.lists(user.id),
      });
    },
  });
  const columns: DataTableColumn<RoleSummary>[] = [
    {
      id: "role",
      header: t("library.columns.role"),
      headerClassName: "px-3 sm:px-5",
      className: "px-3 py-2 whitespace-normal sm:px-5",
      cell: (profile) => (
        <Link
          href={routes.roleProfiles.detail(profile.id)}
          title={profile.title}
          className="group flex min-h-11 flex-col justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">
            {profile.title}
          </span>
          <span className="mt-1 text-xs text-muted-foreground">
            {profile.seniorityLevel
              ? seniorityLabel(labels, profile.seniorityLevel)
              : t("library.seniorityToReview")}
          </span>
          <time
            dateTime={profile.createdAt}
            className="text-xs text-muted-foreground tabular-nums md:hidden"
          >
            {fmt.date(profile.createdAt, "dayMonthYear")}
          </time>
        </Link>
      ),
    },
    {
      id: "status",
      header: t("library.columns.status"),
      headerClassName: "w-28 px-1.5 sm:w-40 sm:px-4",
      className: "px-1.5 whitespace-normal sm:px-4",
      cell: (profile) => <RoleProfileStatus status={profile.status} />,
    },
    {
      id: "created",
      header: t("library.columns.created"),
      headerClassName: "hidden w-36 md:table-cell lg:w-44",
      className:
        "hidden text-xs text-muted-foreground tabular-nums md:table-cell",
      cell: (profile) => (
        <time dateTime={profile.createdAt}>
          {fmt.date(profile.createdAt, "dayMonthYear")}
        </time>
      ),
    },
  ];
  return (
    <section className="mx-auto w-full max-w-6xl space-y-6 sm:space-y-8">
      <header
        aria-labelledby="role-profile-heading"
        className="flex flex-col items-start gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between sm:gap-6 motion-safe:duration-300 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1"
      >
        <div className="space-y-2">
          <h1
            id="role-profile-heading"
            className="text-3xl leading-tight font-extrabold text-balance sm:text-4xl sm:leading-tight"
          >
            {t("library.heading")}
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
            {t("library.description")}
          </p>
        </div>
        <CreateButton
          href={routes.roleProfiles.new}
          linkRef={createLink}
          label={t("library.add")}
          className="h-11 w-full shrink-0 sm:w-auto"
        />
      </header>
      <DataPanel
        icon={FileText}
        summary={
          loading || results.isError
            ? t("library.saved")
            : t(filtered ? "library.matches" : "library.summary", { total })
        }
        toolbar={
          <div className="grid w-full gap-2.5 sm:flex sm:items-center sm:justify-between">
            <InputGroup className="h-11 bg-card sm:max-w-sm">
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                ref={searchInput}
                type="search"
                aria-label={t("library.searchLabel")}
                placeholder={t("library.searchPlaceholder")}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setOffset(0);
                }}
              />
            </InputGroup>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value === "all" ? value : statusSchema.parse(value));
                setOffset(0);
              }}
            >
              <SelectTrigger
                aria-label={t("library.statusFilter")}
                className="w-full gap-2 bg-card px-3 hover:bg-muted data-[size=default]:h-11 sm:w-44"
              >
                <SlidersHorizontal
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectItem value="all">{t("library.allStatuses")}</SelectItem>
                {statusSchema.options.map((value) => (
                  <SelectItem key={value} value={value}>
                    {statusLabel(labels, value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
        footer={
          !results.isError &&
          total > ROLE_PROFILES_PAGE_SIZE &&
          visibleOffset <= lastOffset && (
            <PanelPagination
              page={visibleOffset / ROLE_PROFILES_PAGE_SIZE + 1}
              pageSize={ROLE_PROFILES_PAGE_SIZE}
              total={total}
              disabled={loading}
              label={t("library.pagesLabel")}
              onPageChange={(page) =>
                setOffset((page - 1) * ROLE_PROFILES_PAGE_SIZE)
              }
            />
          )
        }
      >
        {loading ? (
          <TableSkeleton
            columns={columns.length + 1}
            label={t("library.loading")}
          />
        ) : results.error ? (
          <ErrorState
            variant="inline"
            description={roleError(results.error)}
            onRetry={() => void results.refetch()}
            retryLabel={t("library.retry")}
            isRetrying={results.isFetching}
          />
        ) : rows.length === 0 ? (
          filtered ? (
            <EmptyState
              icons={[Search]}
              title={t("library.noMatches.title")}
              description={t("library.noMatches.description")}
            >
              <Button
                variant="outline"
                className="mt-4 min-h-11"
                onClick={() => {
                  setSearch("");
                  setStatus("all");
                  setOffset(0);
                  searchInput.current?.focus();
                }}
              >
                {t("library.clearFilters")}
              </Button>
            </EmptyState>
          ) : total > 0 ? (
            <EmptyState
              variant="plain"
              icons={[FileText]}
              title={t("library.pastEnd")}
              description=""
            >
              <Button
                variant="outline"
                className="mt-4 min-h-11"
                onClick={() => setOffset(lastOffset)}
              >
                {t("library.lastPage")}
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icons={[FileText]}
              title={t("library.empty.title")}
              description={t("library.empty.description")}
              action={{
                label: t("library.empty.action"),
                href: routes.roleProfiles.new,
                icon: Plus,
              }}
            />
          )
        ) : (
          <PanelTable
            rows={rows}
            columns={columns}
            className="bg-card shadow-xs"
            tableClassName="min-w-0 table-fixed"
            getRowId={(profile) => profile.id}
            label={t("library.tableLabel")}
            rowActionLabel={t("library.columns.actions")}
            rowActionClassName="w-13 px-1 sm:w-17 sm:px-3"
            rowAction={(profile) => (
              <Button
                variant="ghost"
                size="icon"
                className="size-11 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
                aria-label={t("library.deleteLabel", { title: profile.title })}
                title={t("library.deleteLabel", { title: profile.title })}
                onClick={(event) => {
                  deleteTrigger.current = event.currentTarget;
                  remove.reset();
                  setSelected(profile);
                }}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          />
        )}
      </DataPanel>
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setSelected(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Several rows open this dialog; return focus to the actual opener.
            if (deleteTrigger.current?.isConnected)
              deleteTrigger.current.focus();
            else createLink.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("library.delete.title")}</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {t("library.delete.description", {
                title: selected?.title ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          {remove.error && (
            <p role="alert" className="text-sm text-destructive">
              {roleError(remove.error)}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              className="h-auto min-h-11 py-2 whitespace-normal"
              disabled={remove.isPending}
              onClick={() => setSelected(null)}
            >
              {t("library.delete.keep")}
            </Button>
            <ShakeButton
              label={
                remove.isPending
                  ? t("library.delete.pending")
                  : t("library.delete.confirm")
              }
              disabled={remove.isPending}
              onClick={() => {
                if (selected) remove.mutate(selected.id);
              }}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

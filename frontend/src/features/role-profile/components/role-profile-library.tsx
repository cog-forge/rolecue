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
import { FileText, Trash2 } from "lucide-react";
import type { DataTableColumn } from "@/components/data-table/data-table";
import {
  DataPanel,
  PanelPagination,
  PanelTable,
} from "@/components/data-table/data-panel";
import { Button } from "@/components/ui/button";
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
  ROLE_PROFILES_PAGE_SIZE,
  roleProfileKeys,
} from "../api/requests";
import type { RoleSummary } from "../schemas/role-profile-schema";
import { seniorityLabel } from "../lib/labels";
import { useRoleError } from "../lib/use-role-error";
import { RoleProfileStatus } from "./role-profile-status";
import { useFormatters } from "@/lib/i18n/use-formatters";

export function RoleProfileLibrary() {
  const t = useTranslations("candidate.roleProfiles");
  const labels = useTranslations("candidate.roleProfiles.labels");
  const roleError = useRoleError();
  const fmt = useFormatters();
  const user = useSessionUser();
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<RoleSummary | null>(null);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const createLink = useRef<HTMLAnchorElement | null>(null);
  const query = useQuery({
    queryKey: roleProfileKeys.list(user.id, offset),
    queryFn: ({ signal }) => listRoleProfiles(offset, signal),
    refetchOnMount: "always",
    retry: false,
  });
  const remove = useMutation({
    mutationFn: deleteRoleProfile,
    onSuccess: async (_, id) => {
      // The opener disappears when the list refetches; restore focus to a stable action.
      deleteTrigger.current = null;
      setSelected(null);
      if (offset > 0 && query.data?.items.length === 1)
        setOffset(Math.max(0, offset - ROLE_PROFILES_PAGE_SIZE));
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
      // TableCell defaults to nowrap; a long title must wrap instead of widening the table.
      className: "whitespace-normal",
      cell: (profile) => (
        <Link
          href={routes.roleProfiles.detail(profile.id)}
          title={profile.title}
          className="group flex min-h-11 max-w-96 flex-col justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere] group-hover:underline group-hover:underline-offset-4">
            {profile.title}
          </span>
          <span className="mt-0.5 text-xs text-muted-foreground">
            {profile.seniorityLevel
              ? seniorityLabel(labels, profile.seniorityLevel)
              : t("library.seniorityToReview")}
          </span>
        </Link>
      ),
    },
    {
      id: "status",
      header: t("library.columns.status"),
      cell: (profile) => <RoleProfileStatus status={profile.status} />,
    },
    {
      id: "created",
      header: t("library.columns.created"),
      className: "text-xs text-muted-foreground tabular-nums",
      cell: (profile) => (
        <time dateTime={profile.createdAt}>
          {fmt.date(profile.createdAt, "dayMonthYear")}
        </time>
      ),
    },
  ];
  return (
    <section className="mx-auto w-full max-w-6xl space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div className="space-y-3">
          <p className="text-xs font-semibold tracking-widest text-workspace-accent uppercase">
            {t("library.eyebrow")}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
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
        />
      </header>
      {query.isPending ? (
        <TableSkeleton label={t("library.loading")} />
      ) : query.error ? (
        <ErrorState
          variant="inline"
          description={roleError(query.error)}
          onRetry={() => void query.refetch()}
          retryLabel={t("library.retry")}
        />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          icons={[FileText]}
          title={t("library.empty.title")}
          description={t("library.empty.description")}
          action={{
            label: t("library.empty.cta"),
            href: routes.roleProfiles.new,
            variant: "outline",
          }}
        />
      ) : (
        <DataPanel
          icon={FileText}
          summary={t("library.summary", {
            total: query.data.pagination.total,
          })}
          footer={
            query.data.pagination.total > ROLE_PROFILES_PAGE_SIZE && (
              <PanelPagination
                page={offset / ROLE_PROFILES_PAGE_SIZE + 1}
                pageSize={ROLE_PROFILES_PAGE_SIZE}
                total={query.data.pagination.total}
                disabled={query.isFetching}
                label={t("library.pagesLabel")}
                onPageChange={(page) =>
                  setOffset((page - 1) * ROLE_PROFILES_PAGE_SIZE)
                }
              />
            )
          }
        >
          <PanelTable
            rows={query.data.items}
            columns={columns}
            getRowId={(profile) => profile.id}
            label={t("library.tableLabel")}
            rowActionLabel={t("library.columns.actions")}
            rowAction={(profile) => (
              <Button
                variant="ghost"
                size="icon"
                className="size-10 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                aria-label={t("library.deleteLabel", { title: profile.title })}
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
        </DataPanel>
      )}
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

"use client";

import { ShakeButton } from "@/components/ui/shake-button";
import { CreateButton } from "@/components/ui/create-button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { FileText, Plus, Search } from "lucide-react";
import { FilterBar, FilterSelect } from "@/components/data-table/filter-bar";
import { DataPanel, PanelPagination } from "@/components/data-table/data-panel";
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
  listRoleProfilesForSearch,
  ROLE_PROFILES_PAGE_SIZE,
  roleProfileKeys,
} from "../api/requests";
import { statusSchema, type RoleSummary } from "../schemas/role-profile-schema";
import { statusLabel } from "../lib/labels";
import { useRoleError } from "../lib/use-role-error";
import {
  RoleProfileCard,
  RoleProfileCardsSkeleton,
  roleProfileGrid,
} from "./role-profile-card";
import { PageHeader } from "@/components/layout/page-header";

// The colours of the status badges on the cards.
const statusDot = {
  draft: "bg-muted-foreground",
  analyzing: "bg-brand-primary",
  review: "bg-tone-rose",
  confirmed: "bg-tone-mint",
} as const satisfies Record<RoleSummary["status"], string>;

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
  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setOffset(0);
    searchInput.current?.focus();
  };
  return (
    <section className="w-full space-y-6 sm:space-y-8">
      <PageHeader
        titleId="role-profile-heading"
        title={t("library.heading")}
        actions={
          <CreateButton
            href={routes.roleProfiles.new}
            linkRef={createLink}
            label={t("library.add")}
            className="h-11 w-full shrink-0 sm:w-auto"
          />
        }
      />
      <DataPanel
        toolbar={
          <FilterBar
            label={t("library.searchLabel")}
            searchRef={searchInput}
            search={{
              value: search,
              label: t("library.searchLabel"),
              placeholder: t("library.searchPlaceholder"),
              onChange: (value) => {
                setSearch(value);
                setOffset(0);
              },
            }}
            count={
              loading || results.isError
                ? null
                : t(filtered ? "library.matches" : "library.summary", { total })
            }
            onClear={filtered ? clearFilters : undefined}
          >
            <FilterSelect
              label={t("library.statusFilter")}
              value={status}
              rest="all"
              options={[
                { value: "all", label: t("library.allStatuses") },
                ...statusSchema.options.map((value) => ({
                  value,
                  label: statusLabel(labels, value),
                  dot: statusDot[value],
                })),
              ]}
              onChange={(value) => {
                setStatus(value);
                setOffset(0);
              }}
            />
          </FilterBar>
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
          <RoleProfileCardsSkeleton label={t("library.loading")} />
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
              cue="think"
              title={t("library.noMatches.title")}
              description={t("library.noMatches.description")}
            >
              <Button
                variant="outline"
                className="mt-4 min-h-11"
                onClick={clearFilters}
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
          <ul aria-label={t("library.tableLabel")} className={roleProfileGrid}>
            {rows.map((profile) => (
              <RoleProfileCard
                key={profile.id}
                profile={profile}
                userId={user.id}
                onDelete={(trigger) => {
                  deleteTrigger.current = trigger;
                  remove.reset();
                  setSelected(profile);
                }}
              />
            ))}
          </ul>
        )}
      </DataPanel>
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setSelected(null);
        }}
      >
        <DialogContent
          className="gap-5 p-6 sm:max-w-lg"
          closeClassName="top-4 right-4"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Several rows open this dialog; return focus to the actual opener.
            if (deleteTrigger.current?.isConnected)
              deleteTrigger.current.focus();
            else createLink.current?.focus();
          }}
        >
          <DialogHeader className="gap-2 pr-10">
            <DialogTitle>{t("library.delete.title")}</DialogTitle>
            <DialogDescription className="leading-relaxed [overflow-wrap:anywhere]">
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
          <DialogFooter className="-mx-6 -mb-6 px-6 py-4">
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

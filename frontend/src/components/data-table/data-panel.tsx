"use client";

import { useId, useState, type ReactNode, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { IconTile } from "@/components/ui/icon-tile";
import { cn } from "@/lib/utils";
import type { DataTableColumn } from "./data-table";

/**
 * The frame of a list, with no card around it: a summary and actions on top, a toolbar of filters under them, then the table
 * and its footer. Everything the reader acts on sits above the rows.
 */
export function DataPanel({
  icon: Icon,
  summary,
  description,
  actions,
  toolbar,
  footer,
  children,
  className,
}: {
  /** Leave out `icon` and `summary` when the page title already says what the list is. */
  icon?: LucideIcon;
  /** Live text such as the entry count; announced politely when it changes. */
  summary?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="data-panel"
      className={cn(
        "flex w-full min-w-0 flex-col gap-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-(--duration-fast)",
        className,
      )}
    >
      {(summary || actions) && (
        <div className="flex items-center justify-between gap-4">
          <div
            className={cn(
              "flex min-w-0 gap-3",
              description ? "items-start" : "items-center",
            )}
          >
            {Icon && <IconTile icon={Icon} />}
            <div className="flex min-w-0 flex-col gap-1">
              <p
                role="status"
                aria-live="polite"
                className="font-heading text-xl leading-tight font-bold"
              >
                {summary}
              </p>
              {description && (
                <p className="text-sm leading-5 text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
      )}
      {toolbar && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {toolbar}
        </div>
      )}
      {children}
      {footer}
    </div>
  );
}

/** The rows of a DataPanel. `rowAction` is a trailing icon cell, such as an "open" link. */
/** Opens a row from anywhere on it, through the link marked `data-row-link`. The link stays the one tab stop. */
export function openRow(event: MouseEvent<HTMLElement>) {
  const row = event.currentTarget;
  const target = event.target as HTMLElement;
  // A click in a dialog opened from the row bubbles here through React, but is not on the row.
  if (!row.contains(target)) return;
  if (target.closest("a, button, input, select, textarea, label, summary"))
    return;
  if (window.getSelection()?.toString()) return;
  const link = row.querySelector<HTMLAnchorElement>("a[data-row-link]");
  if (!link) return;
  if (event.metaKey || event.ctrlKey) window.open(link.href, "_blank");
  else link.click();
}

export function PanelTable<T>({
  rows,
  columns,
  getRowId,
  label,
  rowAction,
  rowActionLabel,
  rowActionClassName,
  className,
  tableClassName,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  label: string;
  rowAction?: (row: T) => ReactNode;
  /** Screen-reader header of the trailing cell. */
  rowActionLabel?: string;
  rowActionClassName?: string;
  className?: string;
  tableClassName?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70",
        className,
      )}
    >
      <Table
        aria-label={label}
        className={cn("min-w-160 text-left", tableClassName)}
      >
        <TableHeader className="bg-muted">
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => (
              <TableHead
                key={column.id}
                scope="col"
                className={cn(
                  "h-10 px-4 text-xs font-semibold text-muted-foreground",
                  column.headerClassName,
                )}
              >
                {column.header}
              </TableHead>
            ))}
            {rowAction && (
              <TableHead
                scope="col"
                className={cn("w-12 px-3", rowActionClassName)}
              >
                <span className="sr-only">{rowActionLabel}</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={getRowId(row)}
              onClick={openRow}
              className="border-border/70 has-[[data-row-link]]:cursor-pointer"
            >
              {columns.map((column) => (
                <TableCell
                  key={column.id}
                  className={cn("px-4 py-3", column.className)}
                >
                  {column.cell(row)}
                </TableCell>
              ))}
              {rowAction && (
                <TableCell
                  className={cn("px-3 py-3 text-right", rowActionClassName)}
                >
                  {rowAction(row)}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Compact footer: where the reader is in the list, a jump to any page, and previous / next. */
export function PanelPagination({
  page,
  pageSize,
  total,
  disabled,
  label,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  disabled: boolean;
  label: string;
  onPageChange: (page: number) => void;
}) {
  const t = useTranslations("common.dataTable");
  const jumpId = useId();
  const [jump, setJump] = useState("");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const offset = (page - 1) * pageSize;
  const jumpPage = Number(jump);
  const validJump =
    jump !== "" &&
    Number.isInteger(jumpPage) &&
    jumpPage >= 1 &&
    jumpPage <= pages &&
    jumpPage !== page;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
      <p className="tabular-nums">
        {total
          ? t("results", {
              start: String(offset + 1),
              end: String(Math.min(offset + pageSize, total)),
              total: String(total),
              page: String(page),
              pages: String(pages),
            })
          : t("noResults")}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {pages > 1 && (
          <form
            aria-label={t("goToPage")}
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (disabled || !validJump) return;
              onPageChange(jumpPage);
              setJump("");
            }}
          >
            <label htmlFor={jumpId}>{t("jumpTo")}</label>
            <Input
              id={jumpId}
              type="number"
              min={1}
              max={pages}
              step={1}
              inputMode="numeric"
              className="h-10 w-20 [appearance:textfield] text-center text-sm shadow-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
              value={jump}
              disabled={disabled}
              onChange={(event) => setJump(event.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              className="h-10"
              disabled={disabled || !validJump}
            >
              {t("go")}
            </Button>
          </form>
        )}
        <nav aria-label={label} className="flex items-center gap-1">
          <Button
            variant="outline"
            className="group/prev size-10"
            aria-label={t("previousPage")}
            disabled={disabled || page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft
              className="transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) motion-safe:group-hover/prev:-translate-x-0.5"
              aria-hidden
            />
          </Button>
          <Button
            variant="outline"
            className="group/next size-10"
            aria-label={t("nextPage")}
            disabled={disabled || page >= pages}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRight
              className="transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) motion-safe:group-hover/next:translate-x-0.5"
              aria-hidden
            />
          </Button>
        </nav>
      </div>
    </div>
  );
}

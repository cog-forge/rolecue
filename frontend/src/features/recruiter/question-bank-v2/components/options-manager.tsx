"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import {
  createOption,
  deleteOption,
  qbankKeys,
  reorderOptions,
  resetOption,
  updateOption,
} from "../api/qbank2";
import type { BankOption, OptionKind } from "../api/types";
import { useBankOptions } from "../hooks/use-bank-options";
import { toHex } from "../utils/colors";
import { customCount, moveKey } from "../utils/options";
import { ColorField } from "./color-field";
import { OptionChip } from "./option-chip";
import { useBankUsage } from "./usage-banner";

const NAME_MAX = 40;
const DESC_MAX = 200;
const LEAVE_EMPTY = "__none__";

/** A status is a state, so it can be renamed and replaced but never hidden. */
const canHide = (kind: OptionKind) => kind !== "status";

// One manager for every configurable list: statuses, difficulties, question types, seniority levels and archive
// reasons. Built-in values can be renamed, recoloured, hidden and reordered; custom values can also be deleted,
// after choosing where their questions go.
export function OptionsManager({ kind }: { kind: OptionKind }) {
  const t = useTranslations("qbank.settings.options");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const bank = useBankOptions();
  const { entitlements } = useBankUsage();
  const list = bank.sets[kind];
  const limitEntitlement = entitlements?.find(
    (e) => e.key === "qbank.max_custom_options",
  );
  const limit =
    typeof limitEntitlement?.value === "number" ? limitEntitlement.value : null;
  const used = customCount(list);
  const atLimit = limit !== null && used >= limit;

  const [dialog, setDialog] = useState<
    { mode: "add" } | { mode: "edit"; option: BankOption } | null
  >(null);
  const [deleting, setDeleting] = useState<BankOption | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);

  // The order shown while a reorder is being saved, so the row does not jump back and forth.
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const shown = useMemo(() => {
    if (!pendingOrder) return list;
    const byKey = new Map(list.map((o) => [o.key, o]));
    const ordered = pendingOrder
      .map((k) => byKey.get(k))
      .filter((o): o is BankOption => !!o);
    const rest = list.filter((o) => !pendingOrder.includes(o.key));
    return [...ordered, ...rest];
  }, [list, pendingOrder]);

  const refresh = () => {
    // Names and colours show on every question, filter and facet, so everything that reads them reloads.
    void cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
  };

  const reorder = useMutation({
    mutationFn: (keys: string[]) => reorderOptions(kind, keys),
    onSuccess: () => refresh(),
    onError: (e) => gooeyToast.error(errorMessage(e)),
    onSettled: () => setPendingOrder(null),
  });
  const toggleHidden = useMutation({
    mutationFn: (o: BankOption) =>
      updateOption(kind, o.key, { hidden: !o.hidden }),
    onSuccess: (o) => {
      refresh();
      gooeyToast.success(
        o.hidden
          ? t("hiddenDone", { name: bank.nameOf(o) })
          : t("shownDone", { name: bank.nameOf(o) }),
      );
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const reset = useMutation({
    mutationFn: (o: BankOption) => resetOption(kind, o.key),
    onSuccess: (o) => {
      refresh();
      gooeyToast.success(t("resetDone", { name: bank.nameOf(o) }));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const keys = shown.map((o) => o.key);
    const next = moveKey(
      keys,
      keys.indexOf(String(e.active.id)),
      keys.indexOf(String(e.over.id)),
    );
    setPendingOrder(next);
    reorder.mutate(next);
  };

  // A value just added stays highlighted for a moment, at the end of the list.
  useEffect(() => {
    if (!newKey) return;
    const id = setTimeout(() => setNewKey(null), 2500);
    return () => clearTimeout(id);
  }, [newKey]);

  return (
    <section className="space-y-4" aria-labelledby={`qb-options-${kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id={`qb-options-${kind}`} className="text-lg font-semibold">
            {t(`kinds.${kind}.title`)}
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t(`kinds.${kind}.description`)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {limit !== null && !bank.isError && (
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium tabular-nums",
                atLimit
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-brand-primary/10 text-brand-primary-ink ",
              )}
              title={t("limitHint")}
            >
              {t("limit", { used, limit })}
            </span>
          )}
          <Button
            className="cursor-pointer gap-1.5 bg-brand-primary font-semibold text-white hover:bg-brand-primary/90"
            onClick={() => setDialog({ mode: "add" })}
            disabled={atLimit}
            title={atLimit ? t("limitReached") : undefined}
          >
            <Plus className="size-4" aria-hidden />
            {t("add")}
          </Button>
        </div>
      </div>

      {bank.isLoading ? (
        <ul className="space-y-2" aria-busy>
          {Array.from({ length: 4 }).map((_, i) => (
            <li key={i}>
              <Skeleton className="h-[3.75rem] w-full rounded-xl" />
            </li>
          ))}
        </ul>
      ) : bank.isError ? (
        <ErrorState
          variant="compact"
          title={t("loadFailedTitle", { name: t(`kinds.${kind}.title`) })}
          description={t("loadFailedBody")}
          onRetry={() => void bank.refresh()}
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={shown.map((o) => o.key)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="space-y-2">
              {shown.map((o) => (
                <OptionRow
                  key={o.key}
                  kind={kind}
                  option={o}
                  name={bank.nameOf(o)}
                  highlighted={o.key === newKey}
                  busy={toggleHidden.isPending || reset.isPending}
                  onEdit={() => setDialog({ mode: "edit", option: o })}
                  onDelete={() => setDeleting(o)}
                  onToggleHidden={() => toggleHidden.mutate(o)}
                  onReset={() => reset.mutate(o)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      <p className="text-xs text-muted-foreground">
        {t(`kinds.${kind}.footnote`)}
      </p>

      {dialog && (
        <OptionFormDialog
          kind={kind}
          option={dialog.mode === "edit" ? dialog.option : null}
          existing={list}
          onClose={() => setDialog(null)}
          onSaved={(saved, created) => {
            setDialog(null);
            refresh();
            if (created) setNewKey(saved.key);
          }}
        />
      )}
      {deleting && (
        <DeleteOptionDialog
          kind={kind}
          option={deleting}
          candidates={list.filter(
            (o) =>
              o.key !== deleting.key &&
              !o.hidden &&
              (kind !== "status" || !o.system),
          )}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

function OptionRow({
  kind,
  option,
  name,
  highlighted,
  busy,
  onEdit,
  onDelete,
  onToggleHidden,
  onReset,
}: {
  kind: OptionKind;
  option: BankOption;
  name: string;
  highlighted: boolean;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onToggleHidden: () => void;
  onReset: () => void;
}) {
  const t = useTranslations("qbank.settings.options");
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: option.key });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition,
  };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex min-h-[3.75rem] items-center gap-3 rounded-xl border bg-card px-3 py-2 shadow-xs transition-colors hover:bg-muted/40",
        highlighted && "border-brand-primary bg-brand-primary/10",
        option.hidden && "bg-muted/30",
        isDragging && "relative z-10 shadow-lg ring-2 ring-brand-primary/40",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("drag", { name })}
        title={t("dragHint")}
        className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-brand-primary/10 hover:text-brand-primary-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing dark:hover:text-brand-primary-ink"
      >
        <GripVertical className="size-4" aria-hidden />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:w-56">
          <OptionChip
            name={name}
            color={option.color}
            className={cn("px-2.5 py-1 text-sm", option.hidden && "opacity-60")}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {option.system ? (
            <Badge variant="outline" className="gap-1 text-xs">
              <Lock className="size-3" aria-hidden />
              {t("builtIn")}
            </Badge>
          ) : (
            <Badge className="border-0 bg-brand-primary/15 text-xs text-brand-primary-ink ">
              {t("custom")}
            </Badge>
          )}
          {option.hidden && (
            <Badge className="gap-1 border-0 bg-amber-500/15 text-xs text-amber-700 dark:text-amber-300">
              <EyeOff className="size-3" aria-hidden />
              {t("hiddenBadge")}
            </Badge>
          )}
          {option.system && option.name !== option.default_name && (
            <span
              className="truncate text-xs text-muted-foreground"
              title={t("wasNamed", { name: option.default_name })}
            >
              {t("wasNamed", { name: option.default_name })}
            </span>
          )}
          {option.description && (
            <span
              className="min-w-0 truncate text-xs text-muted-foreground"
              title={option.description}
            >
              {option.description}
            </span>
          )}
        </div>
      </div>

      <span
        className={cn(
          "hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums sm:inline-block",
          option.usage > 0
            ? "bg-brand-primary/10 text-brand-primary-ink "
            : "bg-muted text-muted-foreground",
        )}
      >
        {t("usage", { count: option.usage })}
      </span>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          className="cursor-pointer gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground "
          onClick={onEdit}
          aria-label={t("editAria", { name })}
        >
          <Pencil className="size-3.5" aria-hidden />
          <span className="hidden md:inline">{t("edit")}</span>
        </Button>
        {canHide(kind) && (
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer gap-1.5 border-amber-500/50 bg-amber-500/10 font-semibold text-amber-700 hover:bg-amber-600 hover:text-white dark:text-amber-300"
            onClick={onToggleHidden}
            disabled={busy}
            aria-label={
              option.hidden ? t("showAria", { name }) : t("hideAria", { name })
            }
            title={option.hidden ? t("showHint") : t("hideHint")}
          >
            {option.hidden ? (
              <Eye className="size-3.5" aria-hidden />
            ) : (
              <EyeOff className="size-3.5" aria-hidden />
            )}
            <span className="hidden lg:inline">
              {option.hidden ? t("show") : t("hide")}
            </span>
          </Button>
        )}
        {option.system && option.customized && (
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer gap-1.5 border-sky-500/50 bg-sky-500/10 font-semibold text-sky-700 hover:bg-sky-600 hover:text-white dark:text-sky-300"
            onClick={onReset}
            disabled={busy}
            aria-label={t("resetAria", { name })}
            title={t("resetHint")}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            <span className="hidden lg:inline">{t("reset")}</span>
          </Button>
        )}
        {!option.system && (
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer gap-1.5 border-rose-500/50 bg-rose-500/10 font-semibold text-rose-700 hover:bg-rose-600 hover:text-white dark:text-rose-300"
            onClick={onDelete}
            aria-label={t("deleteAria", { name })}
          >
            <Trash2 className="size-3.5" aria-hidden />
            <span className="hidden md:inline">{t("delete")}</span>
          </Button>
        )}
      </div>
    </li>
  );
}

function OptionFormDialog({
  kind,
  option,
  existing,
  onClose,
  onSaved,
}: {
  kind: OptionKind;
  option: BankOption | null;
  existing: BankOption[];
  onClose: () => void;
  onSaved: (saved: BankOption, created: boolean) => void;
}) {
  const t = useTranslations("qbank.settings.options");
  const errorMessage = useApiErrorMessage();
  const bank = useBankOptions();
  const editing = option !== null;
  const [name, setName] = useState(option ? bank.nameOf(option) : "");
  const [color, setColor] = useState(option ? option.color : "#7c3aed");
  const [description, setDescription] = useState(option?.description ?? "");
  const [hidden, setHidden] = useState(option?.hidden ?? false);

  const trimmed = name.trim().replace(/\s+/g, " ");
  const clash = existing.some(
    (o) =>
      o.key !== option?.key &&
      bank.nameOf(o).toLowerCase() === trimmed.toLowerCase(),
  );
  const invalid = trimmed.length < 1 || trimmed.length > NAME_MAX || clash;
  const colour = toHex(color);

  const save = useMutation({
    mutationFn: async () => {
      if (!option) {
        return createOption(kind, {
          name: trimmed,
          color: colour,
          description: description.trim() || null,
        });
      }
      const body: Parameters<typeof updateOption>[2] = {};
      if (trimmed !== bank.nameOf(option)) body.name = trimmed;
      if (colour !== toHex(option.color)) body.color = colour;
      if ((description.trim() || null) !== (option.description ?? null))
        body.description = description.trim() || null;
      if (canHide(kind) && hidden !== option.hidden) body.hidden = hidden;
      if (Object.keys(body).length === 0) return option;
      return updateOption(kind, option.key, body);
    },
    onSuccess: (saved) => {
      gooeyToast.success(
        editing ? t("saved") : t("created", { name: bank.nameOf(saved) }),
      );
      onSaved(saved, !editing);
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("editTitle")
              : t("addTitle", { noun: t(`kinds.${kind}.noun`) })}
          </DialogTitle>
          <DialogDescription>
            {editing && option.system ? t("editBuiltInHint") : t("formHint")}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid) save.mutate();
          }}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="qb-option-name">{t("name")}</Label>
              <span
                className={cn(
                  "text-xs tabular-nums",
                  trimmed.length > NAME_MAX
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {trimmed.length}/{NAME_MAX}
              </span>
            </div>
            <Input
              id="qb-option-name"
              value={name}
              maxLength={NAME_MAX + 10}
              autoFocus
              aria-invalid={clash || undefined}
              placeholder={t("namePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
            {clash && (
              <p className="text-xs text-destructive">{t("nameTaken")}</p>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <ColorField
              value={colour}
              onChange={(v) => setColor(toHex(v))}
              label={t("color")}
            />
            <div className="space-y-1">
              <span className="text-sm font-medium">{t("preview")}</span>
              <div className="flex h-9 items-center">
                <OptionChip
                  name={trimmed || t("namePlaceholder")}
                  color={colour}
                  className="px-2.5 py-1 text-sm"
                />
              </div>
            </div>
            {editing &&
              option.system &&
              colour !== toHex(option.default_color) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="cursor-pointer gap-1.5 text-sky-700 hover:bg-sky-500/10 dark:text-sky-300"
                  onClick={() => setColor(option.default_color)}
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {t("defaultColor")}
                </Button>
              )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="qb-option-desc">{t("description")}</Label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {description.length}/{DESC_MAX}
              </span>
            </div>
            <Textarea
              id="qb-option-desc"
              rows={2}
              value={description}
              maxLength={DESC_MAX}
              placeholder={t("descriptionPlaceholder")}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {editing && canHide(kind) && (
            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2">
              <div className="min-w-0">
                <Label htmlFor="qb-option-hidden" className="cursor-pointer">
                  {t("hiddenLabel")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t("hiddenHint")}
                </p>
              </div>
              <Switch
                id="qb-option-hidden"
                checked={hidden}
                onCheckedChange={setHidden}
              />
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="cursor-pointer"
              onClick={onClose}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              className="cursor-pointer bg-brand-primary font-semibold text-white hover:bg-brand-primary/90"
              disabled={invalid || save.isPending}
            >
              {editing ? t("save") : t("create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteOptionDialog({
  kind,
  option,
  candidates,
  onClose,
  onDeleted,
}: {
  kind: OptionKind;
  option: BankOption;
  candidates: BankOption[];
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations("qbank.settings.options");
  const errorMessage = useApiErrorMessage();
  const bank = useBankOptions();
  const [target, setTarget] = useState(LEAVE_EMPTY);
  const name = bank.nameOf(option);

  const remove = useMutation({
    mutationFn: () =>
      deleteOption(kind, option.key, target === LEAVE_EMPTY ? null : target),
    onSuccess: (r) => {
      gooeyToast.success(
        t("deleted", { name, count: r?.questions_updated ?? 0 }),
      );
      onDeleted();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("deleteTitle", { name })}</DialogTitle>
          <DialogDescription>{t(`kinds.${kind}.deleteBody`)}</DialogDescription>
        </DialogHeader>
        {option.usage > 0 ? (
          <div className="space-y-3">
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-800 dark:text-amber-200">
              {t("deleteUsed", { count: option.usage })}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="qb-option-move">{t("moveTo")}</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger
                  id="qb-option-move"
                  className="w-full cursor-pointer"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={LEAVE_EMPTY}>
                    {t(`kinds.${kind}.leaveEmpty`)}
                  </SelectItem>
                  {candidates.map((o) => (
                    <SelectItem key={o.key} value={o.key}>
                      {bank.nameOf(o)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("deleteUnused")}</p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer"
            onClick={onClose}
          >
            {t("cancel")}
          </Button>
          <Button
            variant="destructive"
            className="cursor-pointer gap-1.5 font-semibold"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            <Trash2 className="size-4" aria-hidden />
            {t("deleteConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

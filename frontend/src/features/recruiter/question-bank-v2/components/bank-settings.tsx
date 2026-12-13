"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { Archive, ArchiveRestore, FolderTree, GitMerge, ListChecks, Pencil, Plus, Tags } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import {
  createCustomField,
  createLabel,
  listCustomFields,
  listLabels,
  mergeLabel,
  qbankKeys,
  updateCustomField,
  updateLabel,
} from "../api/qbank2";
import type { FieldDefinition, Label as LabelModel } from "../api/types";
import { dotClass, LABEL_COLORS } from "../utils/colors";
import { TopicsManager } from "./topics-manager";
import { ColorField } from "./color-field";
import { LabelChip } from "./label-chip";
import { UsageBanner } from "./usage-banner";

// Labels and custom fields management (spec §3). The same panels are reused by the Admin console for system items.
export function BankSettings() {
  const t = useTranslations("qbank.settings");
  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/recruiter/question-bank", label: t("back") }} title={t("title")} description={t("description")} />
      <UsageBanner />
      <Tabs defaultValue="topics" className="gap-4">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl p-1 sm:w-fit">
          <TabsTrigger value="topics" className="cursor-pointer gap-1.5 px-4 py-2">
            <FolderTree className="size-4" aria-hidden />
            {t("tabTopics")}
          </TabsTrigger>
          <TabsTrigger value="labels" className="cursor-pointer gap-1.5 px-4 py-2">
            <Tags className="size-4" aria-hidden />
            {t("tabLabels")}
          </TabsTrigger>
          <TabsTrigger value="fields" className="cursor-pointer gap-1.5 px-4 py-2">
            <ListChecks className="size-4" aria-hidden />
            {t("tabFields")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="topics">
          <TopicsManager />
        </TabsContent>
        <TabsContent value="labels">
          <LabelsManager scope="owner" />
        </TabsContent>
        <TabsContent value="fields">
          <FieldsManager scope="owner" />
        </TabsContent>
      </Tabs>
    </div>
  );
}

type Api = {
  listLabels: () => Promise<LabelModel[]>;
  createLabel: (b: { name: string; color?: string }) => Promise<LabelModel>;
  updateLabel: (id: string, b: { name?: string; color?: string; archived?: boolean }) => Promise<LabelModel>;
};

export function LabelsManager({ scope, api }: { scope: "owner" | "system"; api?: Api }) {
  const t = useTranslations("qbank.settings.labels");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const a: Api = api ?? { listLabels: () => listLabels(true), createLabel, updateLabel };
  const key = [...qbankKeys.labels(user.id), scope] as const;
  const labels = useQuery({ queryKey: key, queryFn: () => a.listLabels() });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: qbankKeys.labels(user.id) });
    void cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
  };

  const [name, setName] = useState("");
  const [color, setColor] = useState<string>("gray");
  const [editing, setEditing] = useState<LabelModel | null>(null);
  const [merging, setMerging] = useState<LabelModel | null>(null);

  const create = useMutation({
    mutationFn: () => a.createLabel({ name: name.trim(), color }),
    onSuccess: () => {
      setName("");
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; body: { name?: string; color?: string; archived?: boolean } }) => a.updateLabel(v.id, v.body),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const rows = (labels.data ?? []).filter((l) => (scope === "owner" ? true : l.system));
  return (
    <section className="space-y-3 rounded-xl border p-4" aria-labelledby="qb-labels-h">
      <div>
        <h2 id="qb-labels-h" className="text-base font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{scope === "owner" ? t("description") : t("systemDescription")}</p>
      </div>
      <form
        className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/40 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="qb-label-name">{t("name")}</Label>
          <Input id="qb-label-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={32} className="w-56" />
        </div>
        <ColorField value={color} onChange={setColor} label={t("color")} />
        <Button type="submit" disabled={!name.trim() || create.isPending} className="gap-1.5 bg-violet-600 text-white hover:bg-violet-500">
          <Plus className="size-4" aria-hidden />
          {t("create")}
        </Button>
        {name.trim() && (
          <div className="flex h-9 items-center gap-2 text-xs text-muted-foreground">
            {t("preview")}
            <LabelChip name={name.trim()} color={color} />
          </div>
        )}
      </form>

      {labels.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((l) => (
            <li key={l.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50", l.archived_at && "opacity-60")}>
              <LabelChip name={l.name} color={l.color} />
              {l.system && scope === "owner" && <Badge variant="outline">{t("system")}</Badge>}
              {l.archived_at && <Badge variant="outline">{t("archived")}</Badge>}
              <span className="text-xs text-muted-foreground tabular-nums">{t("usage", { count: l.usage_count })}</span>
              <div className="ml-auto flex gap-1">
                {(!l.system || scope === "system") && (
                  <>
                    <Button size="sm" variant="outline" className="cursor-pointer gap-1" onClick={() => setEditing(l)}>
                      <Pencil className="size-3.5" aria-hidden />
                      {t("edit")}
                    </Button>
                    {scope === "owner" && (
                      <Button size="sm" variant="ghost" className="gap-1" onClick={() => setMerging(l)}>
                        <GitMerge className="size-4" aria-hidden />
                        {t("merge")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="gap-1"
                      onClick={() => update.mutate({ id: l.id, body: { archived: !l.archived_at } })}
                    >
                      {l.archived_at ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
                      {l.archived_at ? t("unarchive") : t("archive")}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <EditLabelDialog label={editing} onClose={() => setEditing(null)} onSave={(body) => editing && update.mutate({ id: editing.id, body })} busy={update.isPending} />
      <MergeDialog
        source={merging}
        targets={(labels.data ?? []).filter((l) => !l.archived_at)}
        onClose={() => setMerging(null)}
        onDone={() => {
          setMerging(null);
          refresh();
        }}
      />
    </section>
  );
}

function EditLabelDialog({
  label,
  onClose,
  onSave,
  busy,
}: {
  label: LabelModel | null;
  onClose: () => void;
  onSave: (b: { name?: string; color?: string }) => void;
  busy: boolean;
}) {
  const t = useTranslations("qbank.settings.labels");
  return (
    <Dialog open={!!label} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{label && <EditLabelForm key={label.id} label={label} onClose={onClose} onSave={onSave} busy={busy} title={t("editTitle")} />}</DialogContent>
    </Dialog>
  );
}

function EditLabelForm({
  label,
  onClose,
  onSave,
  busy,
  title,
}: {
  label: LabelModel;
  onClose: () => void;
  onSave: (b: { name?: string; color?: string }) => void;
  busy: boolean;
  title: string;
}) {
  const t = useTranslations("qbank.settings.labels");
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t("renameHint")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="qb-label-edit">{t("name")}</Label>
          <Input id="qb-label-edit" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
        </div>
        <ColorField value={color} onChange={setColor} label={t("color")} />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button disabled={busy || !name.trim()} onClick={() => onSave({ name: name.trim(), color })}>
          {t("save")}
        </Button>
      </DialogFooter>
    </>
  );
}

function MergeDialog({
  source,
  targets,
  onClose,
  onDone,
}: {
  source: LabelModel | null;
  targets: LabelModel[];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("qbank.settings.labels");
  const errorMessage = useApiErrorMessage();
  const [into, setInto] = useState("");
  const merge = useMutation({
    mutationFn: () => mergeLabel(source!.id, into),
    onSuccess: () => {
      gooeyToast.success(t("merged"));
      setInto("");
      onDone();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  return (
    <Dialog open={!!source} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("mergeTitle", { name: source?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("mergeHint")}</DialogDescription>
        </DialogHeader>
        <Select value={into} onValueChange={setInto}>
          <SelectTrigger aria-label={t("mergeInto")}>
            <SelectValue placeholder={t("mergeInto")} />
          </SelectTrigger>
          <SelectContent>
            {targets
              .filter((l) => l.id !== source?.id)
              .map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button disabled={!into || merge.isPending} onClick={() => merge.mutate()}>
            {t("merge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- custom fields ----

type FieldApi = {
  list: () => Promise<FieldDefinition[]>;
  create: typeof createCustomField;
  update: typeof updateCustomField;
};

const FIELD_TYPES = ["text", "number", "select", "multi_select", "date", "boolean", "url"] as const;

export function FieldsManager({ scope, api }: { scope: "owner" | "system"; api?: FieldApi }) {
  const t = useTranslations("qbank.settings.fields");
  const tType = useTranslations("qbank.settings.fieldTypes");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const a: FieldApi = api ?? { list: () => listCustomFields(true), create: createCustomField, update: updateCustomField };
  const fields = useQuery({ queryKey: [...qbankKeys.customFields(user.id), scope], queryFn: () => a.list() });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: qbankKeys.customFields(user.id) });
    void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) });
  };

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [type, setType] = useState<(typeof FIELD_TYPES)[number]>("select");
  const [optionsText, setOptionsText] = useState("");
  const [required, setRequired] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      a.create({
        key: key.trim(),
        name: name.trim(),
        type,
        required,
        options:
          type === "select" || type === "multi_select"
            ? optionsText
                .split("\n")
                .map((o) => o.trim())
                .filter(Boolean)
                .map((label) => ({ label }))
            : undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setName("");
      setKey("");
      setOptionsText("");
      setRequired(false);
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (f: FieldDefinition) => a.update(f.id, { archived: !f.archived_at, required: f.required }),
    onSuccess: refresh,
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const rows = (fields.data ?? []).filter((f) => (scope === "owner" ? true : f.system));
  return (
    <section className="space-y-3 rounded-xl border p-4" aria-labelledby="qb-fields-h">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="qb-fields-h" className="text-base font-semibold">
            {t("title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden />
          {t("create")}
        </Button>
      </div>
      {fields.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((f) => (
            <li key={f.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2", f.archived_at && "opacity-60")}>
              <span className="font-medium">{f.name}</span>
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">cf.{f.key}</code>
              <Badge variant="outline">{tType(f.type)}</Badge>
              {f.system && scope === "owner" && <Badge variant="outline">{t("system")}</Badge>}
              {f.options.length > 0 && <span className="text-xs text-muted-foreground">{f.options.map((o) => o.label).join(", ")}</span>}
              {(!f.system || scope === "system") && (
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => toggle.mutate(f)}>
                  {f.archived_at ? t("unarchive") : t("archive")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("createTitle")}</DialogTitle>
            <DialogDescription>{t("createHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="qb-field-name">{t("name")}</Label>
              <Input
                id="qb-field-name"
                value={name}
                maxLength={40}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!key || key === slug(name)) setKey(slug(e.target.value));
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qb-field-key">{t("key")}</Label>
              <Input id="qb-field-key" value={key} maxLength={32} onChange={(e) => setKey(e.target.value)} className="font-mono" />
              <p className="text-xs text-muted-foreground">{t("keyHint")}</p>
            </div>
            <div className="space-y-1">
              <Label>{t("type")}</Label>
              <Select value={type} onValueChange={(v) => setType(v as (typeof FIELD_TYPES)[number])}>
                <SelectTrigger aria-label={t("type")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPES.map((f) => (
                    <SelectItem key={f} value={f}>
                      {tType(f)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(type === "select" || type === "multi_select") && (
              <div className="space-y-1">
                <Label htmlFor="qb-field-options">{t("options")}</Label>
                <textarea
                  id="qb-field-options"
                  rows={4}
                  value={optionsText}
                  onChange={(e) => setOptionsText(e.target.value)}
                  className="w-full rounded-md border bg-background p-2 text-sm"
                />
                <p className="text-xs text-muted-foreground">{t("optionsHint")}</p>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={required} onCheckedChange={(c) => setRequired(c === true)} />
              {t("required")}
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button disabled={!name.trim() || !key.trim() || create.isPending} onClick={() => create.mutate()}>
              {t("createConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function slug(v: string): string {
  return v
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

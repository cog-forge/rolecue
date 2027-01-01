"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  Check,
  CircleAlert,
  Coins,
  Info,
  LoaderCircle,
  MessagesSquare,
  PencilLine,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  changedKeys,
  settingGroups,
  settingKeys,
  warnedKey,
  switchKeys,
  toForm,
  toSwitches,
  toValues,
  type SwitchKey,
  type Switches,
  validateForm,
  type BusinessSettings,
  type SettingKey,
  type SettingsForm,
  type SettingValues,
} from "../schemas/business-settings-schema";
import { DEFAULT_EARLY_STOP_RUN } from "@/features/recruiter/job-postings/schemas/job-posting-schema";
import { useUnsavedChangesGuard } from "@/lib/hooks/use-unsaved-changes-guard";
import { SettingField } from "./setting-field";
import { cn } from "@/lib/utils";

const actionClass = "min-h-11 px-3 whitespace-normal";
const toolbarActionClass =
  "min-h-11 px-2.5 text-xs whitespace-normal @lg:px-3 @lg:text-sm";
const groupIcons = {
  prices: Coins,
  interview: MessagesSquare,
  lifecycle: Timer,
  quotas: SlidersHorizontal,
};

export function BusinessSettingsForm({
  settings,
  saving,
  error,
  onSave,
}: {
  settings: BusinessSettings;
  saving: boolean;
  error: string | null;
  onSave: (values: SettingValues) => void;
}) {
  const t = useTranslations("admin.businessSettings");
  const format = useFormatter();
  const saveButton = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const [form, setForm] = useState<SettingsForm>(() => toForm(settings.values));
  const [switches, setSwitches] = useState<Switches>(() =>
    toSwitches(settings.values),
  );
  // Errors appear after the first save attempt, not while the Admin is still typing.
  const [showErrors, setShowErrors] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmingDefaults, setConfirmingDefaults] = useState(false);
  // One group at a time, chosen in the left menu and kept in the URL hash so it can be shared.
  const [section, setSection] = useState<(typeof settingGroups)[number]["id"]>(
    settingGroups[0].id,
  );
  // Close the save confirmation dialog if the server version changed underneath (e.g. 409 conflict).
  const [seen, setSeen] = useState(settings);
  if (seen.version !== settings.version) {
    setSeen(settings);
    setConfirming(false);
    // Someone else saved first: keep only what this Admin edited and take their values for the rest, so that
    // saving again does not silently put the old values back.
    setForm((current) => {
      const next = toForm(settings.values);
      for (const key of changedKeys(current, seen.values))
        next[key] = current[key];
      return next;
    });
    setSwitches((current) => {
      const next = toSwitches(settings.values);
      for (const key of switchKeys)
        if (current[key] !== seen.values[key]) next[key] = current[key];
      return next;
    });
  }
  useEffect(() => {
    const fromHash = () => {
      const id = window.location.hash.replace("#settings-", "");
      const match = settingGroups.find((g) => g.id === id);
      if (match) setSection(match.id);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const choose = (id: (typeof settingGroups)[number]["id"]) => {
    setSection(id);
    window.history.replaceState(null, "", `#settings-${id}`);
  };

  const errors = validateForm(form, settings.bounds);
  const changed = changedKeys(form, settings.values);
  const changedSwitches = switchKeys.filter(
    (key) => switches[key] !== settings.values[key],
  );
  const dirty = changed.length > 0 || changedSwitches.length > 0;
  const guard = useUnsavedChangesGuard(dirty);
  const invalid = Object.keys(errors).length > 0;
  const differsFromDefaults =
    switchKeys.some((key) => switches[key] !== settings.defaults[key]) ||
    settingKeys.some(
      (key) => form[key].trim() !== String(settings.defaults[key]),
    );

  const update = (key: SettingKey, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = () => {
    if (!dirty || saving) return;
    if (invalid) {
      setShowErrors(true);
      const first = settingKeys.find((key) => errors[key]);
      if (first) {
        // The field may sit in a group that is not open; open it, then focus.
        const owner = settingGroups.find((g) =>
          (g.keys as readonly string[]).includes(first),
        );
        if (owner) setSection(owner.id);
        setTimeout(
          () => document.getElementById(`setting-${first}`)?.focus(),
          0,
        );
      }
      return;
    }
    setConfirming(true);
  };

  return (
    <form
      noValidate
      aria-busy={saving}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="space-y-5"
    >
      <div className="sticky top-header-0 z-20 grid gap-2 rounded-xl border bg-card px-3 py-2 shadow-sm @2xl:flex @2xl:items-center @2xl:justify-between @2xl:gap-4 @2xl:px-4">
        <div
          className="flex min-w-0 items-center gap-2 px-1 text-sm font-medium text-muted-foreground"
          aria-live="polite"
        >
          {dirty ? (
            <PencilLine
              aria-hidden
              className="size-4 shrink-0 text-rolecue-brand"
            />
          ) : (
            <Check
              className="size-4 shrink-0 text-[color:var(--rolecue-cue-green)]"
              aria-hidden
            />
          )}
          <span className={dirty ? "text-foreground" : undefined}>
            {dirty ? t("status.dirty") : t("status.clean")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            className={toolbarActionClass}
            disabled={saving || !differsFromDefaults}
            onClick={() => setConfirmingDefaults(true)}
          >
            <RotateCcw className="hidden size-4 @lg:block" aria-hidden />
            {t("actions.resetDefaults")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className={toolbarActionClass}
            disabled={!dirty || saving}
            onClick={() => {
              setForm(toForm(settings.values));
              setSwitches(toSwitches(settings.values));
              setShowErrors(false);
            }}
          >
            {t("actions.discard")}
          </Button>
          <Button
            ref={saveButton}
            type="submit"
            className={toolbarActionClass}
            disabled={!dirty || saving}
            aria-haspopup="dialog"
          >
            {saving ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden
              />
            ) : (
              <Save className="hidden size-4 @lg:block" aria-hidden />
            )}
            {saving ? t("actions.saving") : t("actions.save")}
          </Button>
        </div>
      </div>

      {error && !confirming && <SaveError error={error} />}

      <div className="grid min-w-0 grid-cols-1 items-start gap-5 @min-[44rem]:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="space-y-4 @min-[44rem]:sticky @min-[44rem]:top-header-20">
          <nav
            aria-label={t("sectionNavigation")}
            className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-2 @min-[44rem]:flex-col @min-[44rem]:overflow-visible"
          >
            {settingGroups.map((group) => {
              const Icon = groupIcons[group.id];
              const active = group.id === section;
              const groupHasError =
                showErrors && group.keys.some((key) => Boolean(errors[key]));
              const groupDirty =
                group.keys.some((key) => changed.includes(key)) ||
                (group.id === "interview" && changedSwitches.length > 0);
              return (
                <button
                  key={group.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => choose(group.id)}
                  className={cn(
                    "flex min-h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors duration-(--duration-quick) outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-brand-primary text-brand-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-brand-primary/10 hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span>{t(`groups.${group.id}.title`)}</span>
                  {groupHasError ? (
                    <span
                      className="ml-auto size-2 shrink-0 rounded-full bg-destructive"
                      title={t("tabStatus.error")}
                      aria-label={t("tabStatus.error")}
                    />
                  ) : groupDirty ? (
                    <span
                      className={cn(
                        "ml-auto size-2 shrink-0 rounded-full",
                        active
                          ? "bg-brand-primary-foreground"
                          : "bg-brand-primary",
                      )}
                      title={t("tabStatus.modified")}
                      aria-label={t("tabStatus.modified")}
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
          <aside
            aria-labelledby="settings-impact"
            className="hidden rounded-xl bg-muted p-4 @min-[44rem]:block"
          >
            <h2
              id="settings-impact"
              className="flex items-center gap-2 text-base font-bold"
            >
              <Info
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              {t("summary.title")}
            </h2>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">
              <p>{t("summary.applies")}</p>
              <p>{t("summary.override")}</p>
            </div>
          </aside>
        </div>
        <div className="min-w-0 space-y-5">
          {settingGroups.map((group) => {
            const Icon = groupIcons[group.id];
            return (
              <section
                key={group.id}
                id={`settings-${group.id}`}
                aria-labelledby={`${group.id}-heading`}
                tabIndex={-1}
                className={cn(
                  "@container/section scroll-mt-28 rounded-2xl bg-card shadow-card ring-1 ring-border/70 focus-visible:outline-2 focus-visible:outline-ring",
                  // Every group stays mounted so a value typed in one is kept while another is open.
                  group.id !== section && "hidden",
                )}
              >
                <header className="flex items-start gap-3 rounded-t-xl border-b bg-muted/50 p-4 @lg/section:px-5">
                  <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-workspace-accent/12 text-rolecue-brand">
                    <Icon className="size-5" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id={`${group.id}-heading`}
                      className="text-lg leading-snug font-bold"
                    >
                      {t(`groups.${group.id}.title`)}
                    </h2>
                    <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                      {t(`groups.${group.id}.description`)}
                    </p>
                  </div>
                </header>
                <div className="divide-y divide-border/75 px-4 @lg/section:px-5">
                  {group.keys.map((key) => (
                    <SettingField
                      key={key}
                      name={key}
                      value={form[key]}
                      defaultValue={settings.defaults[key]}
                      bound={settings.bounds[key]}
                      changed={changed.includes(key)}
                      // A number outside the range is said at once; the rest waits for Save.
                      error={
                        showErrors || errors[key]?.code === "range"
                          ? errors[key]
                          : undefined
                      }
                      disabled={saving}
                      warningKey={warnedKey(key)}
                      groupId={group.id}
                      onChange={(value) => update(key, value)}
                    />
                  ))}
                  {group.id === "interview" &&
                    switchKeys.map((key) => (
                      <SwitchField
                        key={key}
                        name={key}
                        checked={switches[key]}
                        changed={changedSwitches.includes(key)}
                        disabled={saving}
                        onChange={(checked) =>
                          setSwitches((current) => ({
                            ...current,
                            [key]: checked,
                          }))
                        }
                      />
                    ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <Dialog
        open={confirming}
        onOpenChange={(open) => !open && !saving && setConfirming(false)}
      >
        <DialogContent
          className="grid max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-lg motion-reduce:animate-none"
          overlayClassName="bg-black/35 motion-reduce:animate-none"
          showCloseButton={false}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            editButton.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            saveButton.current?.focus();
          }}
        >
          <DialogHeader className="px-4 pt-5 pb-4 sm:px-6">
            <DialogTitle className="text-lg leading-tight font-semibold">
              {t("confirm.title")}
            </DialogTitle>
            <DialogDescription>{t("confirm.description")}</DialogDescription>
            {error && <SaveError error={error} />}
          </DialogHeader>
          <div className="overflow-y-auto px-4 pb-4 sm:px-6">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="pb-2 font-medium">
                    {t("confirm.setting")}
                  </th>
                  <th scope="col" className="px-2 pb-2 text-right font-medium">
                    {t("confirm.current")}
                  </th>
                  <th scope="col" className="pb-2 pl-2 text-right font-medium">
                    {t("confirm.updated")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {changed.map((key) => (
                  <tr key={key}>
                    <th scope="row" className="py-2.5 pr-2 font-medium">
                      {t(`fields.${key}.label`)}
                    </th>
                    <td className="px-2 text-right whitespace-nowrap text-muted-foreground tabular-nums">
                      {format.number(settings.values[key])}
                    </td>
                    <td className="pl-2 text-right font-semibold whitespace-nowrap tabular-nums">
                      {format.number(Number(form[key]))}
                    </td>
                  </tr>
                ))}
                {changedSwitches.map((key) => (
                  <tr key={key}>
                    <th scope="row" className="py-2.5 pr-2 font-medium">
                      {t(`fields.${key}.label`)}
                    </th>
                    <td className="px-2 text-right whitespace-nowrap text-muted-foreground">
                      {t(
                        settings.values[key]
                          ? `fields.${key}.on`
                          : `fields.${key}.off`,
                      )}
                    </td>
                    <td className="pl-2 text-right font-semibold whitespace-nowrap">
                      {t(
                        switches[key]
                          ? `fields.${key}.on`
                          : `fields.${key}.off`,
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter className="m-0 px-4 sm:px-6">
            <Button
              ref={editButton}
              type="button"
              variant="outline"
              className={actionClass}
              disabled={saving}
              onClick={() => setConfirming(false)}
            >
              {t("confirm.cancel")}
            </Button>
            <Button
              type="button"
              className={actionClass}
              disabled={saving || invalid}
              onClick={() => onSave(toValues(form, switches))}
            >
              {saving && (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden
                />
              )}
              {saving ? t("confirm.pending") : t("confirm.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmingDefaults}
        onOpenChange={(open) => {
          if (!open) setConfirmingDefaults(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("resetDefaultsDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("resetDefaultsDialog.description")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className={actionClass}
              onClick={() => setConfirmingDefaults(false)}
            >
              {t("resetDefaultsDialog.cancel")}
            </Button>
            <Button
              type="button"
              className={actionClass}
              onClick={() => {
                setForm(toForm(settings.defaults));
                setSwitches(toSwitches(settings.defaults));
                setConfirmingDefaults(false);
              }}
            >
              {t("resetDefaultsDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={guard.leaving}
        onOpenChange={(open) => {
          if (!open) guard.stay();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("leaveDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("leaveDialog.description")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className={actionClass}
              onClick={guard.stay}
            >
              {t("leaveDialog.stay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className={actionClass}
              onClick={guard.leave}
            >
              {t("leaveDialog.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

// A setting that is on or off rather than a number: the early stop (KAN-392), voice interruption (KAN-419).
function SwitchField({
  name,
  checked,
  changed,
  disabled,
  onChange,
}: {
  name: SwitchKey;
  checked: boolean;
  changed: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const t = useTranslations("admin.businessSettings");
  return (
    <div className="grid gap-3 py-4 @min-[35rem]/section:grid-cols-[minmax(0,1fr)_12rem] @min-[35rem]/section:gap-6 @min-[45rem]/section:grid-cols-[minmax(0,1fr)_14rem]">
      <div className="min-w-0 space-y-1.5">
        <Label
          htmlFor={`setting-${name}`}
          className="text-sm leading-snug font-semibold"
        >
          {t(`fields.${name}.label`)}
        </Label>
        <p
          id={`setting-${name}-help`}
          className="max-w-[62ch] text-sm leading-relaxed text-muted-foreground"
        >
          {t(`fields.${name}.help`, { count: DEFAULT_EARLY_STOP_RUN })}
        </p>
      </div>
      <div className="flex min-h-11 items-center gap-3">
        <Switch
          id={`setting-${name}`}
          checked={checked}
          disabled={disabled}
          aria-describedby={`setting-${name}-help`}
          onCheckedChange={onChange}
        />
        <span
          className={
            changed ? "text-sm font-semibold" : "text-sm text-muted-foreground"
          }
        >
          {t(checked ? `fields.${name}.on` : `fields.${name}.off`)}
        </span>
      </div>
    </div>
  );
}

function SaveError({ error }: { error: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg bg-tone-rose-soft p-3 text-sm"
    >
      <CircleAlert
        className="mt-0.5 size-4 shrink-0 text-destructive"
        aria-hidden
      />
      {error}
    </p>
  );
}

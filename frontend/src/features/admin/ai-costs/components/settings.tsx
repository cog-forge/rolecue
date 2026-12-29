import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeftRight, Gauge, ReceiptText } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  addFxRate,
  addReconciliation,
  aiCosts,
  saveQuota,
} from "../api/ai-costs";
import { utcDay, utcTime } from "../lib/dates";
import {
  fxForm,
  meters,
  quotaForm,
  reconciliationForm,
  type FxInput,
  type QuotaInput,
} from "../schemas/forms";
import type { z } from "zod";
import type { Fx } from "../schemas/ai-costs-schema";
import { CostTable } from "./cost-ui";
import { quotaLabel } from "./overview";
import { PriceSettings } from "./price-settings";
import {
  MutationNotice,
  SettingField,
  SettingSelect,
  SettingsData,
  useCostMutation,
} from "./settings-fields";
import { ThresholdSettings } from "./threshold-settings";

function FxSettings() {
  const t = useTranslations("admin.aiCosts.settings.fx");
  const tSettings = useTranslations("admin.aiCosts.settings");
  const [today] = useState(() => utcDay(Date.now()));
  const rates = useQuery(aiCosts.fxRates());
  const form = useForm<FxInput>({
    resolver: zodResolver(fxForm),
    defaultValues: {
      vnd_per_usd: "",
      source: "",
      effective_at: today,
    },
  });
  const mutation = useCostMutation(addFxRate);
  const { errors, isSubmitting } = form.formState;

  return (
    <Card id="fx" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading
          icon={ArrowLeftRight}
          title={t("title")}
          hint={t("hint")}
        />
      </CardHeader>
      <CardContent className="space-y-5">
        <form
          noValidate
          className="space-y-3"
          onSubmit={form.handleSubmit(async (values) => {
            if (mutation.isPending) return;
            try {
              await mutation.mutateAsync(values);
              form.reset({ ...values, vnd_per_usd: "" });
            } catch {
              /* The mutation notice renders the server error. */
            }
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <SettingField
              label={t("vndPerUsd")}
              inputMode="decimal"
              {...form.register("vnd_per_usd")}
              error={errors.vnd_per_usd?.message}
            />
            <SettingField
              label={t("rateSource")}
              {...form.register("source")}
              error={errors.source?.message}
            />
            <SettingField
              label={t("effectiveFrom")}
              type="date"
              {...form.register("effective_at")}
              error={errors.effective_at?.message}
            />
          </div>
          <Button
            type="submit"
            className="min-h-11"
            disabled={isSubmitting || mutation.isPending}
          >
            {mutation.isPending ? tSettings("saving") : t("addButton")}
          </Button>
          <MutationNotice
            error={mutation.error}
            success={mutation.isSuccess && t("added")}
          />
        </form>
        <SettingsData query={rates} label={t("dataLabel")}>
          {(records) => (
            <CostTable
              label={t("title")}
              headers={[
                t("vndPerUsd"),
                t("sourceHeader"),
                t("effectiveHeader"),
                t("recordedByHeader"),
              ]}
              rows={records.map((rate) => ({
                key: rate.id,
                cells: [
                  rate.vnd_per_usd,
                  rate.source,
                  utcTime(rate.effective_at),
                  rate.by_name || "—",
                ],
              }))}
            />
          )}
        </SettingsData>
      </CardContent>
    </Card>
  );
}

function QuotaSettings() {
  const t = useTranslations("admin.aiCosts.settings.quotas");
  const tSettings = useTranslations("admin.aiCosts.settings");
  const tOverview = useTranslations("admin.aiCosts.overview");
  const quotas = useQuery(aiCosts.quotas());
  const form = useForm<QuotaInput>({
    resolver: zodResolver(quotaForm),
    defaultValues: {
      provider: "",
      meter: "audio_seconds",
      period: "month",
      limit: "",
    },
  });
  const mutation = useCostMutation(saveQuota);
  const { errors, isSubmitting } = form.formState;
  return (
    <Card id="quotas" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading icon={Gauge} title={t("title")} hint={t("hint")} />
      </CardHeader>
      <CardContent className="space-y-5">
        <form
          noValidate
          className="space-y-3"
          onSubmit={form.handleSubmit(async (values) => {
            if (mutation.isPending) return;
            try {
              await mutation.mutateAsync(values);
            } catch {
              /* The mutation notice renders the server error. */
            }
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SettingField
              label={t("provider")}
              {...form.register("provider")}
              error={errors.provider?.message}
            />
            <Controller
              control={form.control}
              name="meter"
              render={({ field }) => (
                <SettingSelect
                  label={t("meter")}
                  options={meters}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  inputRef={field.ref}
                  error={errors.meter?.message}
                />
              )}
            />
            <Controller
              control={form.control}
              name="period"
              render={({ field }) => (
                <SettingSelect
                  label={t("periodUtc")}
                  options={["day", "month"]}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  inputRef={field.ref}
                  error={errors.period?.message}
                />
              )}
            />
            <SettingField
              label={t("limitLabel")}
              inputMode="decimal"
              {...form.register("limit")}
              error={errors.limit?.message}
            />
          </div>
          <Button
            type="submit"
            className="min-h-11"
            disabled={isSubmitting || mutation.isPending}
          >
            {mutation.isPending ? tSettings("saving") : t("save")}
          </Button>
          <MutationNotice
            error={mutation.error}
            success={mutation.isSuccess && t("saved")}
          />
        </form>
        <SettingsData query={quotas} label={t("dataLabel")}>
          {(records) => (
            <CostTable
              label={t("title")}
              headers={[
                t("provider"),
                t("meter"),
                t("periodHeader"),
                t("usedAllowanceHeader"),
                t("periodStartHeader"),
                t("editHeader"),
              ]}
              rows={records.map((quota) => ({
                key: `${quota.provider}/${quota.meter}/${quota.period}`,
                cells: [
                  quota.provider,
                  quota.meter,
                  quota.period,
                  quotaLabel(quota, tOverview),
                  utcDay(quota.period_start),
                  meters.some((meter) => meter === quota.meter) ? (
                    <Button
                      key="edit"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => {
                        const meter = quotaForm.shape.meter.parse(quota.meter);
                        form.reset({
                          provider: quota.provider,
                          meter,
                          period: quota.period,
                          limit: quota.limit,
                        });
                        form.setFocus("limit");
                      }}
                    >
                      {t("editButton")}
                    </Button>
                  ) : (
                    "—"
                  ),
                ],
              }))}
            />
          )}
        </SettingsData>
      </CardContent>
    </Card>
  );
}

function ReconciliationSettings() {
  const t = useTranslations("admin.aiCosts.settings.reconciliation");
  const tSettings = useTranslations("admin.aiCosts.settings");
  const reconciliations = useQuery(aiCosts.reconciliations());
  const form = useForm<z.infer<typeof reconciliationForm>>({
    resolver: zodResolver(reconciliationForm),
    defaultValues: {
      provider: "",
      resource: "",
      period_start: "",
      period_end: "",
      amount: "",
      currency: "USD",
      vnd_per_usd: "",
      environment_only: false,
      source: "",
      difference_reason: "",
    },
  });
  const mutation = useCostMutation(addReconciliation);
  const currency = useWatch({ control: form.control, name: "currency" });
  const { errors, isSubmitting } = form.formState;
  return (
    <Card id="reconciliation" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading
          icon={ReceiptText}
          title={t("title")}
          hint={t("hint")}
        />
      </CardHeader>
      <CardContent className="space-y-5">
        <form
          noValidate
          className="space-y-3"
          onSubmit={form.handleSubmit(async (values) => {
            if (mutation.isPending) return;
            try {
              await mutation.mutateAsync({
                ...values,
                vnd_per_usd: values.vnd_per_usd || null,
              });
              form.reset();
            } catch {
              /* The mutation notice renders the server error. */
            }
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <SettingField
              label={t("provider")}
              {...form.register("provider")}
              error={errors.provider?.message}
            />
            <SettingField
              label={t("resource")}
              {...form.register("resource")}
              error={errors.resource?.message}
            />
            <SettingField
              label={t("billSource")}
              {...form.register("source")}
              error={errors.source?.message}
            />
            <SettingField
              label={t("periodStart")}
              type="date"
              {...form.register("period_start")}
              error={errors.period_start?.message}
            />
            <SettingField
              label={t("periodEnd")}
              type="date"
              {...form.register("period_end")}
              error={errors.period_end?.message}
            />
            <Controller
              control={form.control}
              name="currency"
              render={({ field }) => (
                <SettingSelect
                  label={t("billCurrency")}
                  options={["USD", "VND"]}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  inputRef={field.ref}
                  error={errors.currency?.message}
                />
              )}
            />
            <SettingField
              label={t("billedAmount")}
              inputMode="decimal"
              {...form.register("amount")}
              error={errors.amount?.message}
            />
            <SettingField
              label={
                currency === "VND" ? t("vndPerUsd") : t("vndPerUsdOptional")
              }
              inputMode="decimal"
              {...form.register("vnd_per_usd")}
              error={errors.vnd_per_usd?.message}
            />
            <SettingField
              label={t("differenceReason")}
              {...form.register("difference_reason")}
              error={errors.difference_reason?.message}
            />
          </div>
          <Controller
            control={form.control}
            name="environment_only"
            render={({ field }) => (
              <Label className="flex min-h-11 items-center gap-2">
                <Checkbox
                  ref={field.ref}
                  checked={field.value}
                  onBlur={field.onBlur}
                  onCheckedChange={(checked) =>
                    field.onChange(checked === true)
                  }
                />
                {t("envOnly")}
              </Label>
            )}
          />
          <Button
            type="submit"
            className="min-h-11"
            disabled={isSubmitting || mutation.isPending}
          >
            {mutation.isPending ? tSettings("saving") : t("submit")}
          </Button>
          <MutationNotice
            error={mutation.error}
            success={mutation.isSuccess && t("saved")}
          />
        </form>
        <SettingsData query={reconciliations} label={t("dataLabel")}>
          {(records) => (
            <CostTable
              label={t("tableLabel")}
              headers={[
                t("providerResourceHeader"),
                t("periodHeader"),
                t("billedAmount"),
                t("vndUsdHeader"),
                t("coverageHeader"),
                t("sourceHeader"),
                t("differenceHeader"),
                t("recordedByHeader"),
              ]}
              rows={records.map((record) => ({
                key: record.id,
                cells: [
                  `${record.provider} / ${record.resource}`,
                  `${utcDay(record.period_start)} – ${utcDay(record.period_end)}`,
                  `${record.amount} ${record.currency}`,
                  record.vnd_per_usd ?? "—",
                  record.environment_only ? t("thisEnv") : t("shared"),
                  record.source,
                  record.difference_reason || "—",
                  <span key="audit">
                    {record.by_name || "—"}
                    <br />
                    {utcTime(record.created_at)}
                  </span>,
                ],
              }))}
            />
          )}
        </SettingsData>
      </CardContent>
    </Card>
  );
}

const sectionIds = [
  "threshold",
  "prices",
  "fx",
  "quotas",
  "reconciliation",
] as const;

type SectionId = (typeof sectionIds)[number];

function sectionFromHash(hash: string): SectionId {
  return (
    sectionIds.find((value) => "#" + value === hash) ?? "threshold"
  );
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

// Each setting is its own tab, so a long form never pushes the others below the fold.
export function Settings({ fx }: { fx: Fx | null }) {
  const t = useTranslations("admin.aiCosts.settings");
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => "",
  );
  const section = sectionFromHash(hash);
  return (
    <SlidingTabs
      aria-label={t("sectionsAria")}
      value={section}
      onValueChange={(next) => {
        window.location.hash = next;
      }}
      tabs={sectionIds.map((value) => ({
        value,
        label: t(`sections.${value}`),
      }))}
      listClassName="overflow-x-auto"
      triggerClassName="min-h-10 px-3 py-2 sm:px-4"
    >
      {section === "threshold" && <ThresholdSettings fx={fx} />}
      {section === "prices" && <PriceSettings />}
      {section === "fx" && <FxSettings />}
      {section === "quotas" && <QuotaSettings />}
      {section === "reconciliation" && <ReconciliationSettings />}
    </SlidingTabs>
  );
}

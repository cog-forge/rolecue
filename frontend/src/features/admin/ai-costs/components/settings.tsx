import { useState, useSyncExternalStore } from "react";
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
import { PriceSettings, RecalculationSettings } from "./price-settings";
import {
  MutationNotice,
  SettingField,
  SettingSelect,
  SettingsData,
  useCostMutation,
} from "./settings-fields";
import { ThresholdSettings } from "./threshold-settings";

function FxSettings() {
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
          title="Exchange rates"
          hint="Record the VND per USD rate and when it takes effect."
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
              label="VND per USD"
              inputMode="decimal"
              {...form.register("vnd_per_usd")}
              error={errors.vnd_per_usd?.message}
            />
            <SettingField
              label="Rate source"
              {...form.register("source")}
              error={errors.source?.message}
            />
            <SettingField
              label="Effective from (UTC)"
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
            {mutation.isPending ? "Saving…" : "Add exchange rate"}
          </Button>
          <MutationNotice
            error={mutation.error}
            success={mutation.isSuccess && "Exchange rate added."}
          />
        </form>
        <SettingsData query={rates} label="exchange rates">
          {(records) => (
            <CostTable
              label="Exchange rates"
              headers={[
                "VND per USD",
                "Source",
                "Effective (UTC)",
                "Recorded by",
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
        <SectionHeading
          icon={Gauge}
          title="Free usage allowances"
          hint="A daily or monthly allowance for one provider and meter. Usage is tracked for this environment."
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
            } catch {
              /* The mutation notice renders the server error. */
            }
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SettingField
              label="Provider"
              {...form.register("provider")}
              error={errors.provider?.message}
            />
            <Controller
              control={form.control}
              name="meter"
              render={({ field }) => (
                <SettingSelect
                  label="Meter"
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
                  label="Period (UTC)"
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
              label="Allowance in meter units"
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
            {mutation.isPending ? "Saving…" : "Save allowance"}
          </Button>
          <MutationNotice
            error={mutation.error}
            success={mutation.isSuccess && "Allowance saved."}
          />
        </form>
        <SettingsData query={quotas} label="free usage allowances">
          {(records) => (
            <CostTable
              label="Free usage allowances"
              headers={[
                "Provider",
                "Meter",
                "Period",
                "Used / allowance",
                "Period start (UTC)",
                "Edit",
              ]}
              rows={records.map((quota) => ({
                key: `${quota.provider}/${quota.meter}/${quota.period}`,
                cells: [
                  quota.provider,
                  quota.meter,
                  quota.period,
                  quotaLabel(quota),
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
                      Edit allowance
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
          title="Provider reconciliation"
          hint="Record the amount and currency from a provider bill, with its resource and billing period."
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
              label="Provider"
              {...form.register("provider")}
              error={errors.provider?.message}
            />
            <SettingField
              label="Resource"
              {...form.register("resource")}
              error={errors.resource?.message}
            />
            <SettingField
              label="Bill source"
              {...form.register("source")}
              error={errors.source?.message}
            />
            <SettingField
              label="Period start (UTC)"
              type="date"
              {...form.register("period_start")}
              error={errors.period_start?.message}
            />
            <SettingField
              label="Period end (UTC, inclusive)"
              type="date"
              {...form.register("period_end")}
              error={errors.period_end?.message}
            />
            <Controller
              control={form.control}
              name="currency"
              render={({ field }) => (
                <SettingSelect
                  label="Bill currency"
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
              label="Billed amount"
              inputMode="decimal"
              {...form.register("amount")}
              error={errors.amount?.message}
            />
            <SettingField
              label={
                currency === "VND" ? "VND per USD" : "VND per USD (optional)"
              }
              inputMode="decimal"
              {...form.register("vnd_per_usd")}
              error={errors.vnd_per_usd?.message}
            />
            <SettingField
              label="Reason for difference (optional)"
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
                This bill covers this environment only
              </Label>
            )}
          />
          <Button
            type="submit"
            className="min-h-11"
            disabled={isSubmitting || mutation.isPending}
          >
            {mutation.isPending ? "Saving…" : "Record reconciliation"}
          </Button>
          <MutationNotice
            error={mutation.error}
            success={mutation.isSuccess && "Reconciliation recorded."}
          />
        </form>
        <SettingsData query={reconciliations} label="reconciliations">
          {(records) => (
            <CostTable
              label="Reconciliations"
              headers={[
                "Provider / resource",
                "Period (UTC)",
                "Billed amount",
                "VND / USD",
                "Coverage",
                "Source",
                "Difference",
                "Recorded by",
              ]}
              rows={records.map((record) => ({
                key: record.id,
                cells: [
                  `${record.provider} / ${record.resource}`,
                  `${utcDay(record.period_start)} – ${utcDay(record.period_end)}`,
                  `${record.amount} ${record.currency}`,
                  record.vnd_per_usd ?? "—",
                  record.environment_only ? "This environment" : "Shared",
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

const sections = [
  { value: "threshold", label: "Monthly alerts" },
  { value: "prices", label: "Meter prices" },
  { value: "recalculations", label: "Recalculation history" },
  { value: "fx", label: "Exchange rates" },
  { value: "quotas", label: "Free allowances" },
  { value: "reconciliation", label: "Reconciliation" },
] as const;

type SectionId = (typeof sections)[number]["value"];

function sectionFromHash(hash: string): SectionId {
  return (
    sections.find((section) => "#" + section.value === hash)?.value ??
    "threshold"
  );
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

// Each setting is its own tab, so a long form never pushes the others below the fold.
export function Settings({ fx }: { fx: Fx | null }) {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => "",
  );
  const section = sectionFromHash(hash);
  return (
    <SlidingTabs
      aria-label="AI cost settings sections"
      value={section}
      onValueChange={(next) => {
        window.location.hash = next;
      }}
      tabs={sections.map(({ value, label }) => ({ value, label }))}
      listClassName="overflow-x-auto"
      triggerClassName="min-h-10 px-3 py-2 sm:px-4"
    >
      {section === "threshold" && <ThresholdSettings fx={fx} />}
      {section === "prices" && <PriceSettings />}
      {section === "recalculations" && <RecalculationSettings />}
      {section === "fx" && <FxSettings />}
      {section === "quotas" && <QuotaSettings />}
      {section === "reconciliation" && <ReconciliationSettings />}
    </SlidingTabs>
  );
}

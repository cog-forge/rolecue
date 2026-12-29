import { formatNumber } from "@/lib/i18n/formatters";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { History, Tag } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SectionHeading } from "@/components/ui/section-heading";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { addPrice, aiCosts, recalculatePrices } from "../api/ai-costs";
import { utcDay, utcTime } from "../lib/dates";
import { scaleDecimal } from "../lib/money";
import {
  meters,
  priceForm,
  repriceForm,
  type PriceInput,
} from "../schemas/forms";
import { CostTable, Money } from "./cost-ui";
import {
  MutationNotice,
  SettingField,
  SettingSelect,
  SettingsData,
  useCostMutation,
} from "./settings-fields";

function meterUnitNoun(meter: string): string {
  if (meter.endsWith("_seconds")) return "seconds";
  if (meter === "characters") return "characters";
  return "tokens";
}

function formatMeterUnit(meter: string, unitSize: number): string {
  if (meter.endsWith("_seconds")) {
    if (unitSize === 3600) return "1 hr (3,600 sec)";
    if (unitSize === 60) return "1 min (60 sec)";
    return `${formatNumber(unitSize, "en")} sec`;
  }
  const noun = meter === "characters" ? "chars" : "tokens";
  if (unitSize === 1_000_000) return `1M ${noun}`;
  if (unitSize === 1_000) return `1K ${noun}`;
  return `${formatNumber(unitSize, "en")} ${noun}`;
}

function PriceForm() {
  const t = useTranslations("admin.aiCosts.settings.prices");
  const tSettings = useTranslations("admin.aiCosts.settings");
  const [today] = useState(() => utcDay(Date.now()));
  const form = useForm<PriceInput>({
    resolver: zodResolver(priceForm),
    defaultValues: {
      provider: "",
      model: "",
      meter: "input_tokens",
      unit_size: 1_000_000,
      usd: "",
      effective_from: today,
    },
  });
  const mutation = useCostMutation(addPrice);
  const [meter, unit, usd] = useWatch({
    control: form.control,
    name: ["meter", "unit_size", "usd"],
  });
  const { errors, isSubmitting } = form.formState;
  const validPrice = priceForm.shape.usd.safeParse(usd);
  const perHour = meter.endsWith("_seconds");
  const measure = perHour
    ? t("measureHour")
    : meter === "characters"
      ? t("measureChars")
      : t("measureTokens");
  const preview =
    validPrice.success && priceForm.shape.unit_size.safeParse(unit).success
      ? scaleDecimal(
          validPrice.data,
          perHour ? "3600" : "1000000",
          BigInt(unit),
        )
      : null;
  const unitKey = meterUnitNoun(meter) as "seconds" | "characters" | "tokens";
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={form.handleSubmit(async (values) => {
        if (mutation.isPending) return;
        try {
          await mutation.mutateAsync(values);
          form.reset({ ...values, usd: "" });
        } catch {
          /* The mutation notice renders the server error. */
        }
      })}
    >
      <h3 className="font-bold">{t("addHeading")}</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <SettingField
          label={t("provider")}
          {...form.register("provider")}
          error={errors.provider?.message}
        />
        <SettingField
          label={t("model")}
          {...form.register("model")}
          error={errors.model?.message}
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
        <SettingField
          label={t("unitSize", { unit: t(`units.${unitKey}`) })}
          type="number"
          min={1}
          step={1}
          {...form.register("unit_size", { valueAsNumber: true })}
          error={errors.unit_size?.message}
        />
        <SettingField
          label={t("priceUsd")}
          inputMode="decimal"
          {...form.register("usd")}
          error={errors.usd?.message}
        />
        <SettingField
          label={t("effectiveFrom")}
          type="date"
          {...form.register("effective_from")}
          error={errors.effective_from?.message}
        />
      </div>
      {preview !== null && (
        <p className="rounded-xl bg-muted p-3 text-sm">
          {t("costPreview", { measure })}{" "}
          <strong className="ml-1">
            <Money usd={preview} />
          </strong>
        </p>
      )}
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
  );
}

function RecalculateDialog() {
  const t = useTranslations("admin.aiCosts.settings.prices");
  const [open, setOpen] = useState(false);
  const inFlight = useRef(false);
  const mutation = useCostMutation(recalculatePrices);
  const form = useForm<z.infer<typeof repriceForm>>({
    resolver: zodResolver(repriceForm),
    defaultValues: { from: "", provider: "", model: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const pending = mutation.isPending || isSubmitting;
  const result = mutation.data;
  return (
    <div className="space-y-2">
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (inFlight.current) return;
          if (next) {
            mutation.reset();
            form.reset();
          }
          setOpen(next);
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" className="min-h-11">
            {t("recalcButton")}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("recalcButton")}</DialogTitle>
            <DialogDescription>{t("recalcDialogDesc")}</DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="space-y-4"
            onSubmit={(event) =>
              void form.handleSubmit(async ({ from, provider, model }) => {
                if (inFlight.current) return;
                inFlight.current = true;
                try {
                  await mutation.mutateAsync({
                    from,
                    provider: provider || undefined,
                    model: model || undefined,
                  });
                  setOpen(false);
                } catch {
                  /* The mutation notice renders the server error. */
                } finally {
                  inFlight.current = false;
                }
              })(event)
            }
          >
            <SettingField
              label={t("recalcFrom")}
              type="date"
              {...form.register("from")}
              error={errors.from?.message}
            />
            <SettingField
              label={t("providerOptional")}
              {...form.register("provider")}
              error={errors.provider?.message}
            />
            <SettingField
              label={t("modelOptional")}
              {...form.register("model")}
              error={errors.model?.message}
            />
            <MutationNotice error={mutation.error} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={pending}
                onClick={() => setOpen(false)}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" className="min-h-11" disabled={pending}>
                {pending ? t("recalculating") : t("confirmRecalc")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <div role="status">
        {result && (
          <p className="text-sm">
            {t("callsChanged", { count: result.rows_changed })} ·{" "}
            <Money usd={result.total_before} /> →{" "}
            <Money usd={result.total_after} />
          </p>
        )}
      </div>
    </div>
  );
}

export function PriceSettings() {
  const t = useTranslations("admin.aiCosts.settings.prices");
  const prices = useQuery(aiCosts.prices());
  return (
    <Card id="prices" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading icon={Tag} title={t("title")} hint={t("hint")} />
      </CardHeader>
      <CardContent className="space-y-6">
        <PriceForm />
        <section className="space-y-2 border-t pt-4">
          <h3 className="font-bold">{t("versionsHeading")}</h3>
          <SettingsData query={prices} label={t("versionsLabel")}>
            {(records) => (
              <CostTable
                label={t("versionsHeading")}
                scrollRows
                headers={[
                  t("provider"),
                  t("model"),
                  t("meter"),
                  t("priceUnitHeader"),
                  t("effectiveHeader"),
                  t("recordedByHeader"),
                ]}
                rows={records.map((record) => ({
                  key: record.id,
                  cells: [
                    record.provider,
                    record.model,
                    record.meter,
                    <span key="price">
                      <Money usd={record.usd} /> /{" "}
                      {formatMeterUnit(record.meter, record.unit_size)}
                    </span>,
                    utcTime(record.effective_from),
                    record.by_name || "—",
                  ],
                }))}
              />
            )}
          </SettingsData>
        </section>
      </CardContent>
    </Card>
  );
}

export function RecalculationSettings() {
  const t = useTranslations("admin.aiCosts.settings.prices");
  const runs = useQuery(aiCosts.recalculations());
  return (
    <Card id="recalculations" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading
          icon={History}
          title={t("recalcTitle")}
          hint={t("recalcHint")}
        />
      </CardHeader>
      <CardContent className="space-y-4">
        <section className="space-y-3">
          <RecalculateDialog />
          <SettingsData query={runs} label={t("recalcHistoryLabel")}>
            {(records) => (
              <CostTable
                label={t("recalcTitle")}
                headers={[
                  t("runHeader"),
                  t("fromHeader"),
                  t("scopeHeader"),
                  t("callsChangedHeader"),
                  t("beforeHeader"),
                  t("afterHeader"),
                  t("runByHeader"),
                ]}
                rows={records.map((run) => ({
                  key: run.id,
                  cells: [
                    utcTime(run.created_at),
                    utcDay(run.from),
                    [run.provider, run.model].filter(Boolean).join(" / ") ||
                      t("allCalls"),
                    run.rows_changed,
                    <Money key="before" usd={run.total_before} />,
                    <Money key="after" usd={run.total_after} />,
                    run.by_name || "—",
                  ],
                }))}
              />
            )}
          </SettingsData>
        </section>
      </CardContent>
    </Card>
  );
}

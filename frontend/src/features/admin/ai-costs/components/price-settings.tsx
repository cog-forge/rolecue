import { formatNumber } from "@/lib/i18n/formatters";
import { useRef, useState } from "react";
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
    ? "an hour"
    : meter === "characters"
      ? "1,000,000 characters"
      : "1,000,000 tokens";
  const preview =
    validPrice.success && priceForm.shape.unit_size.safeParse(unit).success
      ? scaleDecimal(
          validPrice.data,
          perHour ? "3600" : "1000000",
          BigInt(unit),
        )
      : null;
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
      <h3 className="font-bold">Add a price version</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <SettingField
          label="Provider"
          {...form.register("provider")}
          error={errors.provider?.message}
        />
        <SettingField
          label="Model / deployment"
          {...form.register("model")}
          error={errors.model?.message}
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
        <SettingField
          label={`Unit size (${meterUnitNoun(meter)})`}
          type="number"
          min={1}
          step={1}
          {...form.register("unit_size", { valueAsNumber: true })}
          error={errors.unit_size?.message}
        />
        <SettingField
          label="Price in USD"
          inputMode="decimal"
          {...form.register("usd")}
          error={errors.usd?.message}
        />
        <SettingField
          label="Effective from (UTC)"
          type="date"
          {...form.register("effective_from")}
          error={errors.effective_from?.message}
        />
      </div>
      {preview !== null && (
        <p className="rounded-xl bg-muted p-3 text-sm">
          Cost of {measure}{" "}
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
        {mutation.isPending ? "Saving…" : "Add price"}
      </Button>
      <MutationNotice
        error={mutation.error}
        success={mutation.isSuccess && "Price version added."}
      />
    </form>
  );
}

function RecalculateDialog() {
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
            Recalculate past costs
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Recalculate past costs</DialogTitle>
            <DialogDescription>
              Apply the price in force when each call was sent. This updates
              recorded spend and may withdraw alerts.
            </DialogDescription>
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
              label="Recalculate from (UTC)"
              type="date"
              {...form.register("from")}
              error={errors.from?.message}
            />
            <SettingField
              label="Provider (optional)"
              {...form.register("provider")}
              error={errors.provider?.message}
            />
            <SettingField
              label="Model / deployment (optional)"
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
                Cancel
              </Button>
              <Button type="submit" className="min-h-11" disabled={pending}>
                {pending ? "Recalculating…" : "Confirm recalculation"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <div role="status">
        {result && (
          <p className="text-sm">
            {result.rows_changed} calls changed ·{" "}
            <Money usd={result.total_before} /> →{" "}
            <Money usd={result.total_after} />
          </p>
        )}
      </div>
    </div>
  );
}

export function PriceSettings() {
  const prices = useQuery(aiCosts.prices());
  return (
    <Card id="prices" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading
          icon={Tag}
          title="Meter prices"
          hint="Prices are stored in USD. Each call uses the version effective when it was sent."
        />
      </CardHeader>
      <CardContent className="space-y-6">
        <PriceForm />
        <section className="space-y-2 border-t pt-4">
          <h3 className="font-bold">Price versions</h3>
          <SettingsData query={prices} label="price versions">
            {(records) => (
              <CostTable
                label="Price versions"
                scrollRows
                headers={[
                  "Provider",
                  "Model / deployment",
                  "Meter",
                  "Price / unit",
                  "Effective (UTC)",
                  "Recorded by",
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
  const runs = useQuery(aiCosts.recalculations());
  return (
    <Card id="recalculations" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading
          icon={History}
          title="Recalculation history"
          hint="Re-price recorded calls after a meter price changes."
        />
      </CardHeader>
      <CardContent className="space-y-4">
        <section className="space-y-3">
          <RecalculateDialog />
          <SettingsData query={runs} label="recalculation history">
            {(records) => (
              <CostTable
                label="Recalculation history"
                headers={[
                  "Run (UTC)",
                  "From (UTC)",
                  "Scope",
                  "Calls changed",
                  "Before",
                  "After",
                  "Run by",
                ]}
                rows={records.map((run) => ({
                  key: run.id,
                  cells: [
                    utcTime(run.created_at),
                    utcDay(run.from),
                    [run.provider, run.model].filter(Boolean).join(" / ") ||
                      "All calls",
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

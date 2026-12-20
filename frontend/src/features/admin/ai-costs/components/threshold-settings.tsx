import Link from "next/link";
import { Bell, BellRing, RotateCcw } from "lucide-react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { InfoTip } from "@/components/ui/info-tip";
import { SectionHeading } from "@/components/ui/section-heading";
import { routes } from "@/config/routes";
import { aiCosts, saveThreshold } from "../api/ai-costs";
import { dayMs, utcDay, utcTime } from "../lib/dates";
import { formatVnd, scaleDecimal } from "../lib/money";
import { thresholdForm } from "../schemas/forms";
import type { Fx } from "../schemas/ai-costs-schema";
import { CostTable, fxText, Money } from "./cost-ui";
import {
  MutationNotice,
  SettingField,
  SettingsData,
  useCostMutation,
} from "./settings-fields";

export function alertDetailsHref(month: string) {
  const start = new Date(month);
  const next = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1);
  const end = Math.min(next - dayMs, Date.now());
  const params = new URLSearchParams({
    tab: "analysis",
    from: utcDay(start),
    to: utcDay(end),
  });
  return `${routes.admin.aiCosts}?${params}`;
}

function ThresholdForm({ saved, fx }: { saved: string | null; fx: Fx | null }) {
  const form = useForm<z.infer<typeof thresholdForm>>({
    resolver: zodResolver(thresholdForm),
    defaultValues: { usd: saved ?? "" },
  });
  const mutation = useCostMutation(saveThreshold);
  const draft = useWatch({ control: form.control, name: "usd" });
  const valid = thresholdForm.shape.usd.safeParse(draft);
  const equivalent =
    valid.success && valid.data
      ? formatVnd(fx ? scaleDecimal(valid.data, fx.vnd_per_usd) : null)
      : null;
  const { errors, isSubmitting } = form.formState;
  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={form.handleSubmit(async ({ usd }) => {
        if (mutation.isPending) return;
        try {
          const data = await mutation.mutateAsync(usd || null);
          form.reset({ usd: data.usd ?? "" });
        } catch {
          /* The mutation notice renders the server error. */
        }
      })}
    >
      <div className="max-w-md">
        <SettingField
          label="Monthly alert threshold (USD)"
          inputMode="decimal"
          {...form.register("usd")}
          error={errors.usd?.message}
          hint="Leave blank to turn alerts off."
        />
      </div>
      {equivalent && (
        <p className="flex items-center gap-1 text-sm font-medium tabular-nums">
          {equivalent}
          <InfoTip label="Exchange rate used">{fxText(fx)}</InfoTip>
        </p>
      )}
      <Button
        type="submit"
        className="min-h-11"
        disabled={isSubmitting || mutation.isPending}
      >
        {mutation.isPending ? "Saving…" : "Save threshold"}
      </Button>
      <MutationNotice
        error={mutation.error}
        success={mutation.isSuccess && "Threshold saved."}
      />
    </form>
  );
}

export function ThresholdSettings({ fx }: { fx: Fx | null }) {
  const threshold = useQuery(aiCosts.threshold());
  const alerts = useQuery(aiCosts.alerts());
  return (
    <Card id="threshold" className="min-w-0 scroll-mt-20">
      <CardHeader>
        <SectionHeading
          icon={Bell}
          title="Monthly alerts"
          hint="Alert when this environment’s recorded spend reaches the threshold for the UTC month."
        />
      </CardHeader>
      <CardContent className="space-y-6">
        <SettingsData query={threshold} label="the monthly threshold">
          {(data) => (
            <>
              <ThresholdForm saved={data.usd} fx={fx} />
              <section className="space-y-2 border-t pt-4">
                <h3 className="font-semibold">Threshold history</h3>
                <CostTable
                  label="Threshold history"
                  headers={["Changed (UTC)", "Previous", "New", "Changed by"]}
                  rows={data.history.map((change, index) => ({
                    key: change.at + index,
                    cells: [
                      utcTime(change.at),
                      <Money
                        key="from"
                        usd={change.from_usd}
                        unavailable="Off"
                      />,
                      <Money key="to" usd={change.to_usd} unavailable="Off" />,
                      change.by_name || "—",
                    ],
                  }))}
                />
              </section>
            </>
          )}
        </SettingsData>
        <section className="space-y-2 border-t pt-4">
          <h3 className="font-semibold">Alert history</h3>
          <SettingsData query={alerts} label="alert history">
            {(records) => (
              <CostTable
                label="Alert history"
                headers={[
                  "Raised (UTC)",
                  "Recorded",
                  "Threshold",
                  "Status",
                  "Details",
                ]}
                rows={records.map((record) => ({
                  key: record.id,
                  cells: [
                    utcTime(record.created_at),
                    <Money key="total" usd={record.total_usd} />,
                    <Money key="threshold" usd={record.threshold_usd} />,
                    record.withdrawn_at ? (
                      <Badge
                        key="status"
                        variant="outline"
                        className="inline-flex items-center gap-1 border-transparent bg-muted text-xs font-medium text-muted-foreground"
                      >
                        <RotateCcw
                          className="size-3 shrink-0"
                          aria-hidden="true"
                        />
                        Withdrawn {utcTime(record.withdrawn_at)}
                      </Badge>
                    ) : (
                      <Badge
                        key="status"
                        variant="outline"
                        className="inline-flex items-center gap-1 border-transparent bg-destructive/10 text-xs font-medium text-destructive"
                      >
                        <BellRing
                          className="size-3 shrink-0"
                          aria-hidden="true"
                        />
                        {record.incomplete
                          ? "Reached · total may still rise"
                          : "Reached"}
                      </Badge>
                    ),
                    <Link
                      key="details"
                      href={alertDetailsHref(record.month)}
                      className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      View {utcDay(record.month).slice(0, 7)} spend
                    </Link>,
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

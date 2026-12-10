import { z } from "zod";

const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const money = decimal.nullable();
const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const id = z.guid();

export const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullable()
    .transform((items) => items ?? []);

const amount = z.object({ usd: decimal, vnd: money });
const currentFx = z.object({
  vnd_per_usd: decimal,
  effective_at: instant,
  source: z.string(),
});

export const summarySchema = z.object({
  environment: z.string(),
  from: instant,
  to: instant,
  generated_at: instant,
  total_usd: decimal,
  total_vnd: money,
  previous: z.object({
    from: instant,
    to: instant,
    total_usd: decimal,
    has_data: z.boolean(),
  }),
  counts: z.object({
    calls: count,
    pending: count,
    unknown: count,
    missing_usage: count,
    unpriced: count,
  }),
  top_driver: z
    .object({ kind: z.string(), key: z.string(), delta_usd: decimal })
    .nullable(),
  fx: currentFx.nullable(),
  mixed_fx: z.boolean(),
  reconciled: amount.nullable(),
});

const bucketSchema = z.object({
  start: instant,
  total_usd: decimal,
  total_vnd: money,
  groups: list(z.object({ key: z.string(), usd: decimal })),
});

export const seriesSchema = z.object({ buckets: list(bucketSchema) });

export const breakdownSchema = z.object({
  rows: list(
    z.object({
      key: z.string(),
      calls: count,
      ...amount.shape,
      quantity: money,
      meter: z.string().nullable(),
      unknown: count,
      unpriced: count,
    }),
  ),
});

const callItem = z.object({
  id,
  operation_id: id,
  sent_at: instant,
  finished_at: instant.nullable(),
  task: z.string(),
  interview_id: id.nullable(),
  provider: z.string(),
  model: z.string(),
  region: z.string(),
  status: z.string(),
  reason: z.string(),
  cost_usd: money,
  cost_vnd: money,
});

export const callsSchema = z.object({
  items: list(callItem),
  total: count,
  page: count,
  page_size: z.number().int().positive(),
});

export const callDetailSchema = callItem.extend({
  provider_request_id: z.string(),
  meters: list(
    z.object({
      meter: z.string(),
      quantity: decimal,
      unit_size: count.nullable(),
      usd_per_unit: money,
      cost_usd: money,
    }),
  ),
});

export const forecastSchema = z.object({
  state: z.enum([
    "ok",
    "reached",
    "no_spend_today",
    "not_this_month",
    "missing_price",
  ]),
  as_of: instant,
  month_total_usd: decimal,
  today_usd: decimal,
  hourly_rate_usd: decimal,
  daily_rate_usd: decimal,
  month_end_usd: money,
  threshold_usd: money,
  seconds_to_threshold: count.nullable(),
  unknown_calls: count,
  at_least: z.boolean(),
  month_total_vnd: money,
  today_vnd: money,
  daily_rate_vnd: money,
  month_end_vnd: money,
  threshold_vnd: money,
});

export const thresholdSchema = z.object({
  usd: money,
  vnd: money,
  month_total_usd: decimal,
  reached: z.boolean(),
  history: list(
    z.object({
      from_usd: money,
      to_usd: money,
      by_name: z.string(),
      at: instant,
    }),
  ),
});

export const alertSchema = z.object({
  id,
  month: instant,
  threshold_usd: decimal,
  total_usd: decimal,
  incomplete: z.boolean(),
  created_at: instant,
  withdrawn_at: instant.nullable(),
});

const auditFields = { id, by_name: z.string(), created_at: instant };

export const priceSchema = z.object({
  ...auditFields,
  provider: z.string(),
  model: z.string(),
  meter: z.string(),
  unit_size: count,
  usd: decimal,
  effective_from: instant,
});

export const repriceSchema = z.object({
  ...auditFields,
  from: instant,
  provider: z.string().nullable(),
  model: z.string().nullable(),
  rows_changed: count,
  total_before: decimal,
  total_after: decimal,
});

export const fxSchema = currentFx.extend(auditFields);

export const quotaSchema = z.object({
  provider: z.string(),
  meter: z.string(),
  period: z.enum(["day", "month"]),
  limit: decimal,
  used: decimal,
  period_start: instant,
});

export const reconciliationSchema = z.object({
  ...auditFields,
  provider: z.string(),
  resource: z.string(),
  period_start: instant,
  period_end: instant,
  amount: decimal,
  currency: z.enum(["USD", "VND"]),
  vnd_per_usd: money,
  environment_only: z.boolean(),
  source: z.string(),
  difference_reason: z.string(),
});

export type Summary = z.infer<typeof summarySchema>;
export type Fx = z.infer<typeof currentFx>;
export type Forecast = z.infer<typeof forecastSchema>;
export type Quota = z.infer<typeof quotaSchema>;
export type Bucket = z.infer<typeof bucketSchema>;
export type CallItem = z.infer<typeof callItem>;

export type CostFilter = {
  from?: string;
  to?: string;
  provider?: string;
  model?: string;
  task?: string;
  interview_id?: string;
};
export type ChartGroup = "provider" | "model" | "task";
export type GroupBy = ChartGroup | "interview" | "meter";
export type BucketSize = "day" | "week";

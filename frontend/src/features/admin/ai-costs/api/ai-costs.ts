import { queryOptions } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { z } from "zod";
import { apiClient } from "@/lib/api/client";
import {
  alertSchema,
  breakdownSchema,
  callDetailSchema,
  callsSchema,
  forecastSchema,
  fxSchema,
  list,
  priceSchema,
  quotaSchema,
  reconciliationSchema,
  repriceSchema,
  seriesSchema,
  summarySchema,
  thresholdSchema,
  type BucketSize,
  type ChartGroup,
  type CostFilter,
  type GroupBy,
} from "../schemas/ai-costs-schema";
import type {
  FxInput,
  PriceInput,
  QuotaInput,
  ReconciliationInput,
  RepriceInput,
} from "../schemas/forms";

const base = "/admin/ai-costs";
export const aiCostKey = ["admin", "ai-costs"] as const;

const envelope = z.object({ success: z.literal(true), data: z.unknown() });

function decode<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  return schema.parse(envelope.parse(value).data);
}

function get<T extends z.ZodType>(path: string, schema: T, params?: object) {
  return queryOptions({
    queryKey: [...aiCostKey, path, params],
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<unknown>(base + path, {
        params,
        signal,
      });
      return decode(schema, response.data);
    },
  });
}

export const aiCosts = {
  summary: (filter?: CostFilter) => get("/summary", summarySchema, filter),
  series: (
    filter: CostFilter | undefined,
    bucket: BucketSize,
    group_by: ChartGroup = "provider",
  ) => get("/series", seriesSchema, { ...filter, bucket, group_by }),
  breakdown: (filter: CostFilter, group_by: GroupBy) =>
    get("/breakdown", breakdownSchema, { ...filter, group_by }),
  calls: (filter: CostFilter, page: number) =>
    get("/calls", callsSchema, { ...filter, page, page_size: 25 }),
  call: (id: string) =>
    get("/calls/" + encodeURIComponent(id), callDetailSchema),
  forecast: () => get("/forecast", forecastSchema),
  threshold: () => get("/threshold", thresholdSchema),
  alerts: () => get("/alerts", list(alertSchema)),
  prices: () => get("/prices", list(priceSchema)),
  fxRates: () => get("/fx-rates", list(fxSchema)),
  quotas: () => get("/quotas", list(quotaSchema)),
  reconciliations: () => get("/reconciliations", list(reconciliationSchema)),
  recalculations: () => get("/prices/recalculations", list(repriceSchema)),
};

async function write<T extends z.ZodType>(
  method: "post" | "put",
  path: string,
  schema: T,
  data: object,
) {
  const response = await apiClient.request<unknown>({
    method,
    url: base + path,
    data,
  });
  return decode(schema, response.data);
}

export const saveThreshold = (usd: string | null) =>
  write("put", "/threshold", thresholdSchema, { usd });
export const addPrice = (data: PriceInput) =>
  write("post", "/prices", priceSchema, data);
export const recalculatePrices = (data: RepriceInput) =>
  write("post", "/prices/recalculate", repriceSchema, data);
export const addFxRate = (data: FxInput) =>
  write("post", "/fx-rates", fxSchema, data);
export const saveQuota = (data: QuotaInput) =>
  write("put", "/quotas", list(quotaSchema), data);
export const addReconciliation = (data: ReconciliationInput) =>
  write("post", "/reconciliations", reconciliationSchema, data);

export async function exportCosts(filter: CostFilter) {
  const { data } = await apiClient.get<string>(base + "/export.csv", {
    params: filter,
    responseType: "text",
  });
  const url = URL.createObjectURL(
    new Blob([data], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `ai-costs-${filter.from?.slice(0, 10) ?? "month"}-${filter.to?.slice(0, 10) ?? "today"}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function costError(error: unknown, fallback: string) {
  if (isAxiosError(error) && error.response && error.response.status < 500) {
    const body = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(error.response.data);
    if (body.success) return body.data.error.message;
  }
  return fallback;
}

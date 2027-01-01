import { z } from "zod";

const required = z.string().trim().min(1, "Required").max(200);
const optional = z.string().trim().max(200);
const utcDate = z.iso.date("Enter a UTC date.");
const positive = (value: string) => /[1-9]/.test(value);

function decimal(whole: number, fraction: number, signed = false) {
  const pattern = new RegExp(
    `^${signed ? "-?" : ""}\\d{1,${whole}}(\\.\\d{1,${fraction}})?$`,
  );
  return z
    .string()
    .trim()
    .refine((value) => !value.includes(","), "Use a dot for decimals")
    .refine(
      (value) => value.includes(",") || pattern.test(value),
      `Enter a number with up to ${fraction} decimal places.`,
    );
}

export const meters = [
  "input_tokens",
  "cached_input_tokens",
  "output_tokens",
  "audio_seconds",
  "characters",
  "video_seconds",
  "contextualization_tokens",
] as const;
const meter = z.enum(meters);

export const thresholdForm = z.object({
  // One chain rather than a union with "": a union reports "Invalid input" instead of the reason.
  usd: z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      if (value === "") return;
      // A negative number is refused for its sign, not for its decimal places.
      const result = value.startsWith("-")
        ? null
        : decimal(16, 2)
            .refine(positive, "Enter a positive amount.")
            .safeParse(value);
      if (!result?.success)
        ctx.addIssue({
          code: "custom",
          message:
            result?.error.issues[0]?.message ?? "Enter a positive amount.",
        });
    }),
});

export const priceForm = z.object({
  provider: required,
  model: required,
  meter,
  unit_size: z
    .number("Enter a whole number.")
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER),
  usd: decimal(10, 10),
  effective_from: utcDate,
});
export const repriceForm = z.object({
  from: utcDate,
  provider: optional,
  model: optional,
});
export const fxForm = z.object({
  vnd_per_usd: decimal(8, 4).refine(positive, "Enter a positive rate."),
  effective_at: utcDate,
  source: required,
});
export const quotaForm = z.object({
  provider: required,
  meter,
  period: z.enum(["day", "month"]),
  limit: decimal(16, 3).refine(positive, "Enter a positive allowance."),
});
export const reconciliationForm = z
  .object({
    provider: required,
    resource: required,
    period_start: utcDate,
    period_end: utcDate,
    amount: decimal(16, 4, true),
    environment_only: z.boolean(),
    source: required,
    difference_reason: z.string().trim().max(1000),
  })
  .refine((value) => value.period_end >= value.period_start, {
    path: ["period_end"],
    message: "Use a date on or after the start.",
  });

export type PriceInput = z.infer<typeof priceForm>;
export type RepriceInput = { from: string; provider?: string; model?: string };
export type FxInput = z.infer<typeof fxForm>;
export type QuotaInput = z.infer<typeof quotaForm>;
export type ReconciliationInput = z.infer<typeof reconciliationForm> & {
  currency: "USD";
  vnd_per_usd: null;
};

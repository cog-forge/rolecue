import { z } from "zod";

// All posting salaries are stored and displayed in USD.
export const salaryCurrencies = ["USD"] as const;
export const salaryCurrencySchema = z.enum(salaryCurrencies);
export type SalaryCurrency = z.infer<typeof salaryCurrencySchema>;
export const DEFAULT_SALARY_CURRENCY: SalaryCurrency = "USD";

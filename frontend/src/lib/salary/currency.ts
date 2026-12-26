import { z } from "zod";

// The currencies a posting's salary range can use; USD is the default of a new posting. Amounts are never
// converted, so filters and sorting only compare postings of one currency.
export const salaryCurrencies = ["USD", "VND"] as const;
export const salaryCurrencySchema = z.enum(salaryCurrencies);
export type SalaryCurrency = z.infer<typeof salaryCurrencySchema>;
export const DEFAULT_SALARY_CURRENCY: SalaryCurrency = "USD";

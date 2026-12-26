import { describe, expect, it } from "vitest";
import { formattersFor } from "@tests/helpers/intl";
import type { SalaryCurrency } from "@/lib/salary/currency";
import {
  isWideSalaryRange,
  salaryAmount,
  salaryRange,
} from "@/lib/salary/salary-range";

const words = {
  from: (amount: string) => `From ${amount}`,
  upTo: (amount: string) => `Up to ${amount}`,
};
const range = (
  salary_min: number | null,
  salary_max: number | null,
  salary_currency: SalaryCurrency,
  locale: "en" | "vi" = "en",
) =>
  salaryRange(
    { salary_min, salary_max, salary_currency },
    formattersFor(locale),
    words,
  )
    // The space before the currency code does not break; it reads like any other space.
    ?.replaceAll("\u00a0", " ") ?? null;

describe("salaryRange", () => {
  it("shows both amounts with the locale's separators and their currency", () => {
    expect(range(1000, 2000, "USD")).toBe("$1,000 – $2,000");
    expect(range(1000, 2000, "USD", "vi")).toBe("1.000 – 2.000 USD");
    expect(range(20_000_000, 30_000_000, "VND")).toBe(
      "20,000,000 – 30,000,000 VND",
    );
    expect(range(20_000_000, 30_000_000, "VND", "vi")).toBe(
      "20.000.000 – 30.000.000 VND",
    );
  });

  it("shows equal amounts once, zero included", () => {
    expect(range(1500, 1500, "USD")).toBe("$1,500");
    expect(range(0, 0, "USD")).toBe("$0");
    expect(range(0, 500, "USD")).toBe("$0 – $500");
  });

  it("words an older posting with one amount and shows nothing without any", () => {
    expect(range(1500, null, "USD")).toBe("From $1,500");
    expect(range(null, 2500, "VND")).toBe("Up to 2,500 VND");
    expect(range(null, null, "VND")).toBeNull();
  });

  it("keeps the currency on the line of its amount", () => {
    expect(salaryAmount(1000, "VND", formattersFor("en"))).toBe(
      "1,000\u00a0VND",
    );
    expect(salaryAmount(1000, "USD", formattersFor("vi"))).toBe(
      "1.000\u00a0USD",
    );
  });
});

describe("isWideSalaryRange", () => {
  it.each([
    [1000, 3000, false],
    [1000, 3001, true],
    [2000, 1000, false],
    [0, 1000, true],
    [0, 0, false],
  ])("%s to %s -> %s", (min, max, wide) => {
    expect(isWideSalaryRange(min, max)).toBe(wide);
  });
});

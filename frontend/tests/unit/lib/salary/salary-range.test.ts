import { describe, expect, it } from "vitest";
import { formattersFor } from "@tests/helpers/intl";
import { salaryAmount, salaryRange } from "@/lib/salary/salary-range";

const words = {
  from: (amount: string) => `From ${amount}`,
  upTo: (amount: string) => `Up to ${amount}`,
};
const range = (
  salary_min: number | null,
  salary_max: number | null,
  locale: "en" | "vi" = "en",
) =>
  salaryRange(
    { salary_min, salary_max, salary_currency: "USD" },
    formattersFor(locale),
    words,
  )
    // The space before the currency code does not break; it reads like any other space.
    ?.replaceAll("\u00a0", " ") ?? null;

describe("salaryRange", () => {
  it("shows both amounts in USD with the locale's separators", () => {
    expect(range(1000, 2000)).toBe("$1,000 – $2,000");
    expect(range(1000, 2000, "vi")).toBe("1.000 – 2.000 USD");
  });

  it("shows equal amounts once, zero included", () => {
    expect(range(1500, 1500)).toBe("$1,500");
    expect(range(0, 0)).toBe("$0");
    expect(range(0, 500)).toBe("$0 – $500");
  });

  it("words an older posting with one amount and shows nothing without any", () => {
    expect(range(1500, null)).toBe("From $1,500");
    expect(range(null, 2500)).toBe("Up to $2,500");
    expect(range(null, null)).toBeNull();
  });

  it("keeps the currency on the line of its amount", () => {
    expect(salaryAmount(1000, formattersFor("en"))).toBe("$1,000");
    expect(salaryAmount(1000, formattersFor("vi"))).toBe("1.000\u00a0USD");
  });
});

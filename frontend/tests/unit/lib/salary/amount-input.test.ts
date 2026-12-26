import { describe, expect, it } from "vitest";
import {
  caretAfterGrouping,
  groupDigits,
  ungroupDigits,
} from "@/lib/salary/amount-input";

describe("ungroupDigits", () => {
  it.each([
    ["20,000,000", "20000000"],
    ["20.000.000", "20000000"],
    ["20 000 000", "20000000"],
    [" 1000 ", "1000"],
    ["0", "0"],
    ["007", "7"],
    ["", ""],
  ])("%j -> %j", (typed, digits) => {
    expect(ungroupDigits(typed)).toBe(digits);
  });

  it.each(["20tr", "-500", "1e3", "$1,000"])(
    "leaves %j as typed for validation to refuse",
    (typed) => {
      expect(ungroupDigits(typed)).toBe(typed);
    },
  );
});

describe("groupDigits", () => {
  it("groups by thousands in the interface language", () => {
    expect(groupDigits("1000", "en")).toBe("1,000");
    expect(groupDigits("20000000", "en")).toBe("20,000,000");
    expect(groupDigits("20000000", "vi")).toBe("20.000.000");
    expect(groupDigits("999", "vi")).toBe("999");
    expect(groupDigits("", "en")).toBe("");
    // More digits than a number can hold are still the ones that were typed.
    expect(groupDigits("12345678901234567890", "en")).toBe(
      "12,345,678,901,234,567,890",
    );
  });

  it("leaves text that is not an amount alone", () => {
    expect(groupDigits("20tr", "en")).toBe("20tr");
  });
});

describe("caretAfterGrouping", () => {
  // "|" marks the caret in the text the browser reports and in the text shown.
  const caret = (typed: string, shown: string, forward = false) => {
    const position = caretAfterGrouping(
      typed.replace("|", ""),
      typed.indexOf("|"),
      shown,
      forward,
    );
    return `${shown.slice(0, position)}|${shown.slice(position)}`;
  };

  it.each([
    // Typing at the end, where a separator appears.
    ["1000|", "1,000", "1,000|"],
    // Typing in the middle.
    ["1,50|00", "15,000", "15,0|00"],
    ["9|1,000", "91,000", "9|1,000"],
    // Deleting digits, which removes separators before the caret.
    ["1,00|", "100", "100|"],
    ["|000", "0", "|0"],
    // Backspace on a separator steps over it.
    ["1|000", "1,000", "1|,000"],
    // Pasting an amount grouped another way.
    ["20.000.000|", "20,000,000", "20,000,000|"],
  ])("%s -> %s", (typed, shown, expected) => {
    expect(caret(typed, shown)).toBe(expected);
  });

  it("steps over a separator that a forward delete removed", () => {
    expect(caret("1|000", "1,000", true)).toBe("1,|000");
  });
});

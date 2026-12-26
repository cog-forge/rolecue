import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { SalaryAmountInput } from "@/features/recruiter/job-postings/components/salary-amount-input";

const kept: string[] = [];
function Field({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <SalaryAmountInput
      aria-label="Amount"
      value={value}
      onValueChange={(next) => {
        kept.push(next);
        setValue(next);
      }}
    />
  );
}
const field = () => screen.getByLabelText<HTMLInputElement>("Amount");
// What the browser does for one edit: change the text, place the caret, report it.
function edit(text: string, inputType = "insertText") {
  const input = field();
  const caret = text.indexOf("|");
  const value = text.replace("|", "");
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(input, value);
  input.setSelectionRange(caret, caret);
  fireEvent(input, new InputEvent("input", { bubbles: true, inputType }));
}
const shown = () => {
  const { value, selectionStart } = field();
  return `${value.slice(0, selectionStart!)}|${value.slice(selectionStart!)}`;
};

describe("SalaryAmountInput", () => {
  it("groups the digits while they are typed and keeps plain digits", () => {
    kept.length = 0;
    renderWithIntl(<Field />);
    for (const text of ["1|", "10|", "100|", "1000|", "1,0000|"]) edit(text);
    expect(shown()).toBe("10,000|");
    expect(kept.at(-1)).toBe("10000");
  });

  it("groups in the interface language, a loaded amount too", () => {
    renderWithIntl(<Field initial="20000000" />, { locale: "vi" });
    expect(field()).toHaveValue("20.000.000");
    edit("25|.000.000");
    expect(shown()).toBe("25|.000.000");
  });

  it("keeps the caret where the user is editing", () => {
    renderWithIntl(<Field initial="1500000" />);
    edit("1,95|00,000");
    expect(shown()).toBe("19,5|00,000");
    edit("19,|00,000", "deleteContentBackward");
    expect(shown()).toBe("1,9|00,000");
  });

  it("does not get stuck on a separator", () => {
    renderWithIntl(<Field initial="1000" />);
    edit("1|000", "deleteContentBackward");
    expect(shown()).toBe("1|,000");
    edit("1|000", "deleteContentForward");
    expect(shown()).toBe("1,|000");
  });

  it("leaves text that is not an amount as typed", () => {
    renderWithIntl(<Field />);
    edit("20tr|");
    expect(shown()).toBe("20tr|");
  });
});

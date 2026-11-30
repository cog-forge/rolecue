import { beforeAll, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QuestionTypeCombobox } from "@/features/rubrics/components/question-type-combobox";

// cmdk and Radix Popover use browser APIs jsdom does not implement.
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
});

function Harness({
  initial = "concept_explanation",
  onChange = () => {},
  locale = "en",
}: {
  initial?: string;
  onChange?: (value: string) => void;
  locale?: "en" | "vi";
}) {
  const [value, setValue] = useState(initial);
  return (
    <QuestionTypeCombobox
      id="type"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      key={locale}
    />
  );
}

function mount(props: Parameters<typeof Harness>[0] = {}) {
  const locale = props.locale ?? "en";
  return renderWithIntl(<Harness {...props} />, { locale });
}

describe("QuestionTypeCombobox", () => {
  it("shows the chosen type by its name, never as a raw slug", () => {
    mount();
    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveTextContent("Concept explanation");
    expect(trigger).not.toHaveTextContent("concept_explanation");
  });

  it("suggests the system types with a hint, and picking one stores its slug", () => {
    const onChange = vi.fn();
    mount({ onChange });
    fireEvent.click(screen.getByRole("combobox"));
    const list = within(screen.getByRole("listbox"));
    expect(list.getByText("Comparison and choice")).toBeVisible();
    expect(
      list.getByText("Compare options and pick one for a situation."),
    ).toBeVisible();
    fireEvent.click(list.getByText("Scenario debugging"));
    expect(onChange).toHaveBeenCalledWith("scenario_debugging");
    expect(screen.getByRole("combobox")).toHaveTextContent(
      "Scenario debugging",
    );
  });

  it("creates a type of the recruiter's own from what they type, as a valid slug", () => {
    const onChange = vi.fn();
    mount({ onChange });
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.change(
      screen.getByPlaceholderText("Search or type a new type…"),
      {
        target: { value: "System design" },
      },
    );
    fireEvent.click(screen.getByText("Create “System design”"));
    expect(onChange).toHaveBeenCalledWith("system_design");
    expect(screen.getByRole("combobox")).toHaveTextContent("System design");
  });

  it("offers a new type even when what was typed matches no suggestion, in any language", () => {
    const onChange = vi.fn();
    mount({ onChange });
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.change(
      screen.getByPlaceholderText("Search or type a new type…"),
      {
        target: { value: "Kiến trúc hệ thống" },
      },
    );
    fireEvent.click(screen.getByText("Create “Kien truc he thong”"));
    expect(onChange).toHaveBeenCalledWith("kien_truc_he_thong");
  });

  it("does not offer to create a type that already exists", () => {
    mount();
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.change(
      screen.getByPlaceholderText("Search or type a new type…"),
      {
        target: { value: "scenario debugging" },
      },
    );
    expect(screen.queryByText(/^Create /)).not.toBeInTheDocument();
    expect(screen.getByText("Scenario debugging")).toBeVisible();
  });

  it("shows a custom type already on the rubric by name", () => {
    mount({ initial: "api_design" });
    expect(screen.getByRole("combobox")).toHaveTextContent("Api design");
  });

  it("speaks Vietnamese", () => {
    mount({ locale: "vi" });
    expect(screen.getByRole("combobox")).toHaveTextContent(
      "Giải thích khái niệm",
    );
    fireEvent.click(screen.getByRole("combobox"));
    expect(screen.getByText("So sánh và lựa chọn")).toBeVisible();
  });
});

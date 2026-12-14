import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { AdminQuestionBankSetup } from "@/features/admin/question-bank/components/admin-question-bank-setup";

vi.mock(
  "@/features/recruiter/question-bank-v2/components/bank-settings",
  () => ({
    LabelsManager: ({ scope }: { scope: string }) => (
      <div data-testid="labels-manager" data-scope={scope} />
    ),
    FieldsManager: ({ scope }: { scope: string }) => (
      <div data-testid="fields-manager" data-scope={scope} />
    ),
  }),
);

describe("AdminQuestionBankSetup", () => {
  it("renders the page header and system-scoped label and field managers", () => {
    renderWithIntl(<AdminQuestionBankSetup />, { locale: "en" });
    expect(
      screen.getByRole("heading", { level: 1, name: "Question Bank setup" }),
    ).toBeVisible();
    expect(screen.getByTestId("labels-manager")).toHaveAttribute(
      "data-scope",
      "system",
    );
    expect(screen.getByTestId("fields-manager")).toHaveAttribute(
      "data-scope",
      "system",
    );
  });

  it("renders translated Vietnamese heading", () => {
    renderWithIntl(<AdminQuestionBankSetup />, { locale: "vi" });
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Thiết lập Ngân hàng câu hỏi",
      }),
    ).toBeVisible();
  });
});

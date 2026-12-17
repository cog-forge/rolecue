import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { renderWithIntl } from "@tests/helpers/intl";
import { QuestionEditor } from "@/features/recruiter/question-bank/components/question-editor";

function refused(code: string, message = "Backend English", details?: unknown) {
  return new AxiosError(
    "Bad Request",
    "ERR_BAD_REQUEST",
    undefined,
    undefined,
    {
      status: 400,
      statusText: "Bad Request",
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: { success: false, error: { code, message, details } },
    },
  );
}

function editor(serverError?: unknown, error: string | null = null) {
  return (
    <QuestionEditor
      id="q"
      label="Question"
      initial="A saved draft"
      maxLength={1000}
      pending={false}
      error={error}
      serverError={serverError}
      submitLabel="Save"
      pendingLabel="Saving"
      onSubmit={vi.fn().mockResolvedValue(true)}
    />
  );
}

describe("QuestionEditor server errors", () => {
  it("shows the API's length error under the content field, linked and focused, instead of the banner", async () => {
    const { rerender } = renderWithIntl(editor());
    rerender(
      editor(
        refused(
          "QUESTION_CONTENT_LENGTH",
          "content must contain 1 to 1000 characters",
        ),
        "Some of the information isn't valid. Check it and try again.",
      ),
    );

    const field = screen.getByRole("textbox", { name: "Question" });
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    const message = screen.getByText(
      "A question must be between 1 and 1,000 characters. Shorten it and try again.",
    );
    expect(message).toHaveAttribute("role", "alert");
    expect(field.getAttribute("aria-describedby")).toContain(message.id);
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue("A saved draft");
    // The banner is for errors that name no field.
    expect(
      screen.queryByText(
        "Some of the information isn't valid. Check it and try again.",
      ),
    ).not.toBeInTheDocument();
  });

  it("keeps the banner when the error names no field", () => {
    renderWithIntl(
      editor(refused("VALIDATION_ERROR"), "Couldn't save the question."),
    );
    expect(screen.getByText("Couldn't save the question.")).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Question" }),
    ).not.toHaveAttribute("aria-invalid", "true");
  });

  it("says it in Vietnamese too", async () => {
    renderWithIntl(editor(refused("QUESTION_CONTENT_LENGTH")), {
      locale: "vi",
    });
    expect(
      await screen.findByText(
        "Câu hỏi phải dài từ 1 đến 1.000 ký tự. Hãy rút gọn rồi thử lại.",
      ),
    ).toBeInTheDocument();
  });
});

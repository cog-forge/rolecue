import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import { DecisionDialog } from "@/features/admin/moderation/components/decision-dialog";
import type { AIReviewSummary } from "@/features/admin/moderation/schemas/moderation-schema";
import { aiReview } from "../ai-review-fixture";

const review = aiReview({
  checks: {
    "JP-08": { status: "violation", suggestion: "Add the salary range." },
    "JP-10": { status: "violation", suggestion: "Remove the phone number." },
    "JP-09": { status: "warning", suggestion: "Describe the duties." },
  },
});
const prefill = "JP-08: Add the salary range.\nJP-10: Remove the phone number.";

function mount(
  initial: { review?: AIReviewSummary | null; error?: unknown } = {},
  locale: AppLocale = "en",
) {
  const onReject = vi.fn();
  const dialog = (props: typeof initial) => (
    <DecisionDialog
      decision="reject"
      title="Go Backend Engineer"
      review={props.review ?? null}
      pending={false}
      error={props.error ?? null}
      onCancel={() => {}}
      onApprove={() => {}}
      onReject={onReject}
    />
  );
  const view = renderWithIntl(dialog(initial), { locale });
  return {
    onReject,
    update: (props: typeof initial) => view.rerender(dialog(props)),
  };
}
const rule = (id: string) =>
  screen.getByRole("checkbox", { name: new RegExp(`^${id}`) });
const checkedRules = () =>
  screen
    .getAllByRole("checkbox")
    .filter((box) => box.getAttribute("aria-checked") === "true")
    .map((box) => box.closest("label")?.textContent?.slice(0, 5));
const reason = () => screen.getByLabelText(/reason for the recruiter/i);
const type = (value: string) =>
  fireEvent.change(reason(), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Reject posting" }));
function refused(fields: { field: string; reason: string }[]) {
  return new AxiosError("refused", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    data: {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "backend english",
        details: { fields },
      },
    },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}

describe("the rule picker", () => {
  it("offers all 15 rules by severity and starts empty without an AI review", () => {
    mount();
    expect(screen.getAllByRole("checkbox")).toHaveLength(15);
    expect(checkedRules()).toEqual([]);
    expect(reason()).toHaveValue("");
    expect(screen.getByText("No rule chosen yet")).toBeInTheDocument();
    expect(screen.queryByText("AI suggestion")).not.toBeInTheDocument();
    for (const [name, count] of [
      ["Block", 7],
      ["Must fix", 7],
      ["Advice", 1],
    ] as const)
      expect(
        within(screen.getByRole("group", { name })).getAllByRole("checkbox"),
      ).toHaveLength(count);
    expect(
      screen.getByRole("link", { name: /^Read the Job Posting Policy/ }),
    ).toHaveAttribute("target", "_blank");
  });

  it("names the rules in Vietnamese", () => {
    mount({ review }, "vi");
    expect(
      screen.getByRole("checkbox", {
        name: "JP-10 Không ghi thông tin liên hệ AI gợi ý",
      }),
    ).toBeChecked();
    expect(
      screen.getByText("Đã chọn 2 quy tắc: JP-08, JP-10"),
    ).toBeInTheDocument();
  });

  it("starts with the violations AI found, marked as its suggestion and free to change", async () => {
    const { onReject } = mount({ review });
    expect(checkedRules()).toEqual(["JP-08", "JP-10"]);
    expect(screen.getAllByText("AI suggestion")).toHaveLength(2);
    expect(
      screen.getByText("2 rules chosen: JP-08, JP-10"),
    ).toBeInTheDocument();
    fireEvent.click(rule("JP-08"));
    fireEvent.click(rule("JP-02"));
    // The mark tells what AI suggested, not what is chosen.
    expect(screen.getAllByText("AI suggestion")).toHaveLength(2);
    submit();
    await waitFor(() =>
      expect(onReject).toHaveBeenCalledWith(
        expect.objectContaining({ rule_ids: ["JP-02", "JP-10"] }),
      ),
    );
  });

  it("needs at least one rule, explained at the picker", async () => {
    const { onReject } = mount();
    type("Not a real job");
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose at least one rule this posting breaks.",
    );
    expect(
      screen.getByRole("group", { name: /^Rules this posting breaks/ }),
    ).toHaveAccessibleDescription(/Choose at least one rule/);
    await waitFor(() => expect(rule("JP-01")).toHaveFocus());
    expect(onReject).not.toHaveBeenCalled();
    fireEvent.click(rule("JP-01"));
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
  });
});

describe("the reason", () => {
  it("is filled in from the AI suggestions, says so, and can be sent as it is", async () => {
    const { onReject } = mount({ review });
    expect(reason()).toHaveValue(prefill);
    expect(reason()).toHaveAccessibleDescription(
      /Filled in from the AI suggestions/,
    );
    submit();
    await waitFor(() =>
      expect(onReject).toHaveBeenCalledExactlyOnceWith({
        rule_ids: ["JP-08", "JP-10"],
        reject_reason: prefill,
      }),
    );
  });

  it("follows the chosen rules until the Admin types", () => {
    mount({ review });
    fireEvent.click(rule("JP-08"));
    expect(reason()).toHaveValue("JP-10: Remove the phone number.");
    fireEvent.click(rule("JP-09"));
    expect(reason()).toHaveValue(
      "JP-09: Describe the duties.\nJP-10: Remove the phone number.",
    );
    type("My own words");
    fireEvent.click(rule("JP-08"));
    expect(reason()).toHaveValue("My own words");
    expect(reason()).toHaveAccessibleDescription(/Be specific/);
  });

  it("never overwrites typed text or chosen rules when an AI review arrives", () => {
    const { update } = mount();
    type("My own words");
    update({ review });
    expect(reason()).toHaveValue("My own words");
    // The rules were not touched, so they take the suggestion.
    expect(checkedRules()).toEqual(["JP-08", "JP-10"]);
    fireEvent.click(rule("JP-08"));
    update({
      review: aiReview({ checks: { "JP-02": { status: "violation" } } }),
    });
    expect(checkedRules()).toEqual(["JP-10"]);
    expect(reason()).toHaveValue("My own words");
  });

  it("stays empty after the Admin clears it", async () => {
    const { onReject } = mount({ review });
    type("");
    expect(reason()).toHaveValue("");
    submit();
    expect(
      await screen.findByText(
        "Tell the recruiter why this posting is rejected.",
      ),
    ).toBeInTheDocument();
    expect(onReject).not.toHaveBeenCalled();
  });

  it("drops its error once a chosen rule fills it in", async () => {
    mount({ review });
    fireEvent.click(rule("JP-08"));
    fireEvent.click(rule("JP-10"));
    expect(reason()).toHaveValue("");
    submit();
    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    fireEvent.click(rule("JP-08"));
    expect(reason()).toHaveValue("JP-08: Add the salary range.");
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
  });
});

describe("a refused request", () => {
  it("puts each issue the server names on its own control and keeps the draft", async () => {
    const { update } = mount();
    fireEvent.click(rule("JP-08"));
    type("Salary is missing");
    update({
      error: refused([
        { field: "reject_reason", reason: "invalid" },
        { field: "rule_ids", reason: "required" },
      ]),
    });
    await waitFor(() =>
      expect(reason()).toHaveAttribute("aria-invalid", "true"),
    );
    // One message under each control and no line above the buttons.
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(
      screen.getByRole("group", { name: /^Rules this posting breaks/ }),
    ).toHaveAccessibleDescription(/required/i);
    expect(reason()).toHaveValue("Salary is missing");
    expect(checkedRules()).toEqual(["JP-08"]);
  });

  it("shows anything else above the buttons", async () => {
    mount({ error: refused([]) });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't save your decision. Please try again.",
    );
    expect(screen.queryByText("backend english")).not.toBeInTheDocument();
  });
});

describe("approving over broken rules", () => {
  const approve = (value: AIReviewSummary | null) => {
    const onApprove = vi.fn();
    renderWithIntl(
      <DecisionDialog
        decision="approve"
        title="Go Backend Engineer"
        review={value}
        pending={false}
        error={null}
        onCancel={() => {}}
        onApprove={onApprove}
        onReject={() => {}}
      />,
    );
    return onApprove;
  };
  const button = () => screen.getByRole("button", { name: "Approve posting" });

  it("waits for the Admin to say the violations were checked", () => {
    const onApprove = approve(review);
    expect(button()).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /approve anyway/ }));
    fireEvent.click(button());
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("asks nothing more when no required rule is broken", () => {
    approve(null);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(button()).toBeEnabled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { WithdrawSubmission } from "@/features/recruiter/job-postings/components/withdraw-submission";

const mocks = vi.hoisted(() => ({ withdraw: vi.fn() }));
vi.mock("@/features/recruiter/job-postings/api/job-postings", () => ({
  withdrawPosting: mocks.withdraw,
}));

const postingId = "33333333-3333-4333-8333-333333333333";

function setup() {
  const onWithdrawn = vi.fn();
  const onRefused = vi.fn();
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <WithdrawSubmission
        postingId={postingId}
        onWithdrawn={onWithdrawn}
        onRefused={onRefused}
      />
    </QueryClientProvider>,
  );
  return { onWithdrawn, onRefused };
}

describe("WithdrawSubmission", () => {
  beforeEach(() => vi.clearAllMocks());

  it("withdraws only after the confirmation", async () => {
    mocks.withdraw.mockResolvedValue({ id: postingId });
    const { onWithdrawn } = setup();

    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw submission" }),
    );
    expect(mocks.withdraw).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));

    await waitFor(() =>
      expect(onWithdrawn).toHaveBeenCalledWith({ id: postingId }),
    );
    expect(mocks.withdraw).toHaveBeenCalledWith(postingId);
  });

  it("keeps the dialog open and reports a refusal", async () => {
    mocks.withdraw.mockRejectedValue(new Error("nope"));
    const { onWithdrawn, onRefused } = setup();

    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw submission" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onRefused).toHaveBeenCalled();
    expect(onWithdrawn).not.toHaveBeenCalled();
  });
});

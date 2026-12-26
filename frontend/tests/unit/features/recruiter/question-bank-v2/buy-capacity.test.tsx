import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BuyCapacityButton,
  MAX_COINS_PER_PURCHASE,
  QUESTIONS_PER_COIN,
} from "@/features/recruiter/question-bank-v2/components/buy-capacity";
import { renderWithProviders, USER } from "./fixtures";

const mocks = vi.hoisted(() => ({
  buy: vi.fn(),
  wallet: vi.fn(),
  status: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  purchaseCapacity: mocks.buy,
  getCapacityStatus: mocks.status,
}));
vi.mock("@/features/billing/api/wallet", async (orig) => ({
  ...(await orig<typeof import("@/features/billing/api/wallet")>()),
  getWallet: mocks.wallet,
}));
vi.mock("@/features/billing/components/wallet-purchase", () => ({
  AddCoinsDialog: () => null,
}));

const result = (coins: number) => ({
  id: "p1",
  coins,
  questions: coins * QUESTIONS_PER_COIN,
  questions_per_coin: QUESTIONS_PER_COIN,
  limit: 100 + coins * QUESTIONS_PER_COIN,
  purchased_total: coins * QUESTIONS_PER_COIN,
  replayed: false,
});

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Buy more" }));
  return screen.findByRole("dialog");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.wallet.mockResolvedValue({ balance: 5 });
  mocks.status.mockRejectedValue(new Error("no status"));
});

describe("recruiter: buy Question Bank capacity with coins", () => {
  it("prices 100 questions at 1 coin and shows the new limit", async () => {
    renderWithProviders(<BuyCapacityButton limit={100} />);
    const dialog = await openDialog();
    expect(within(dialog).getByText("+100 questions")).toBeInTheDocument();
    expect(within(dialog).getByText("200")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Coins to spend"), {
      target: { value: "3" },
    });
    expect(within(dialog).getByText("+300 questions")).toBeInTheDocument();
    expect(within(dialog).getByText("400")).toBeInTheDocument();
    expect(await within(dialog).findByText("5 coins")).toBeInTheDocument();
  });

  it("does not promise a higher limit now for a renewal that starts later", async () => {
    mocks.status.mockResolvedValue({
      blocks: [
        {
          questions: 100,
          starts_at: "2026-12-01T00:00:00Z",
          expires_at: "2026-12-31T00:00:00Z",
        },
      ],
    });
    renderWithProviders(<BuyCapacityButton limit={200} />);
    const dialog = await openDialog();
    expect(within(dialog).getByText("New limit")).toBeInTheDocument();
    expect(within(dialog).getByText("300")).toBeInTheDocument();
    fireEvent.click(await within(dialog).findByLabelText(/Renew: start on/));
    expect(within(dialog).getByText("Current limit")).toBeInTheDocument();
    expect(within(dialog).getByText("200")).toBeInTheDocument();
    expect(within(dialog).queryByText("300")).not.toBeInTheDocument();
  });

  it("buys with one idempotency key and reports the new limit", async () => {
    mocks.buy.mockResolvedValue(result(2));
    renderWithProviders(<BuyCapacityButton limit={100} />);
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Coins to spend"), {
      target: { value: "2" },
    });
    await within(dialog).findByText("5 coins");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Pay 2 coins" }),
    );
    await waitFor(() => expect(mocks.buy).toHaveBeenCalledTimes(1));
    expect(mocks.buy).toHaveBeenCalledWith(2, expect.any(String));
    expect(String(mocks.buy.mock.calls[0][1]).length).toBeGreaterThanOrEqual(8);
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith(
        "Done: +200 questions. Your limit is now 300.",
      ),
    );
  });

  it("blocks paying more coins than the balance", async () => {
    renderWithProviders(<BuyCapacityButton limit={100} />);
    const dialog = await openDialog();
    await within(dialog).findByText("5 coins");
    fireEvent.change(within(dialog).getByLabelText("Coins to spend"), {
      target: { value: "9" },
    });
    expect(
      within(dialog).getByText(/You do not have enough coins/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Pay 9 coins" }),
    ).toBeDisabled();
    expect(mocks.buy).not.toHaveBeenCalled();
  });

  it("refuses zero, fractions and more than the per-purchase cap", async () => {
    renderWithProviders(<BuyCapacityButton limit={100} />);
    const dialog = await openDialog();
    await within(dialog).findByText("5 coins");
    const input = within(dialog).getByLabelText("Coins to spend");
    for (const bad of ["0", "1.5", String(MAX_COINS_PER_PURCHASE + 1)]) {
      fireEvent.change(input, { target: { value: bad } });
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "Required. A whole number from 1 to 1000.",
      );
      expect(
        within(dialog).getByRole("button", { name: "Pay" }),
      ).toBeDisabled();
    }
  });
});

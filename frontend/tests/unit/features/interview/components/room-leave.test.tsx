import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RoomLeave } from "@/features/interview/components/room-leave";
import { renderWithIntl } from "@tests/helpers/intl";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));

const notRefunded = "Xu dùng cho buổi luyện tập sẽ không được hoàn lại.";
const price = (coins: number) =>
  mocks.get.mockResolvedValue({
    data: { success: true, data: { practice_coins: coins } },
  });

function renderLeave(sessionType: "practice" | "recruitment" = "practice") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <RoomLeave
        live
        sessionType={sessionType}
        userId="u1"
        submitting={false}
        onLeave={vi.fn()}
      />
    </QueryClientProvider>,
    { locale: "vi" },
  );
}
const openLeave = () =>
  fireEvent.click(screen.getByRole("button", { name: "Rời phòng" }));

beforeEach(() => {
  mocks.get.mockReset();
});

describe("RoomLeave", () => {
  it("reads the practice price only once Leave is opened", async () => {
    price(5);
    renderLeave();
    expect(mocks.get).not.toHaveBeenCalled();
    openLeave();
    expect(await screen.findByText(notRefunded)).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("/interviews/practice-price", {
      signal: expect.any(AbortSignal),
    });
  });

  it("says nothing about coins when this Candidate's practice is free (U24)", async () => {
    price(0);
    renderLeave();
    openLeave();
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    // Give the price time to arrive: the line must stay out once it is known.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(notRefunded)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Rời phòng và nộp bài" }),
    ).toBeEnabled();
  });

  it("keeps the line when the price cannot be read", async () => {
    mocks.get.mockRejectedValue(new Error("offline"));
    renderLeave();
    openLeave();
    expect(await screen.findByText(notRefunded)).toBeInTheDocument();
  });

  it("never mentions coins or reads a price in a recruitment interview", () => {
    renderLeave("recruitment");
    openLeave();
    expect(screen.queryByText(notRefunded)).toBeNull();
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

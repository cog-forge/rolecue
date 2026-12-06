import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InformationArticles } from "@/features/marketing/components/information-articles";
import { FaqAnswer } from "@/features/marketing/components/faq-answer";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));

function prices(practice: number, interviewSlot: number, avatarSlot: number) {
  mocks.get.mockResolvedValue({
    data: {
      success: true,
      data: {
        practice_coins: practice,
        interview_slot_coins: interviewSlot,
        avatar_slot_coins: avatarSlot,
        marketplace_min_coins: 1,
        marketplace_max_coins: 1_000_000,
      },
    },
  });
}

function mount(ui: React.ReactElement, locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
    { locale },
  );
}

beforeEach(() => mocks.get.mockReset());

describe("pricing copy", () => {
  it("shows the old fixed prices until the live ones arrive", async () => {
    let arrive: (value: unknown) => void = () => {};
    mocks.get.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    mount(<InformationArticles ids={["practice", "recruitment", "avatar"]} />);
    expect(screen.getByText("Practice · 5 coins")).toBeInTheDocument();
    expect(
      screen.getByText("Recruitment · 1 coin per slot"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Avatar storage · 1 coin per slot"),
    ).toBeInTheDocument();
    // Let the read finish so nothing is left pending when the test ends.
    arrive({ data: { success: false } });
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
  });

  it("prints the prices an Admin set, with the right singular and plural", async () => {
    prices(7, 2, 1);
    mount(<InformationArticles ids={["practice", "recruitment", "avatar"]} />);
    expect(await screen.findByText("Practice · 7 coins")).toBeInTheDocument();
    expect(screen.getByText("Recruitment · 2 coins per slot")).toBeVisible();
    expect(screen.getByText("Avatar storage · 1 coin per slot")).toBeVisible();
    expect(
      screen.getByText(/A practice session costs 7 coins when it starts/),
    ).toBeVisible();
    expect(
      screen.getByText(/Recruiters fund interview slots at 2 coins each/),
    ).toBeVisible();
    expect(screen.queryByText(/\b5 coins\b/)).toBeNull();
  });

  it("states the practice price in the terms and the FAQ too", async () => {
    prices(9, 1, 1);
    mount(
      <>
        <InformationArticles ids={["sessions"]} />
        <FaqAnswer id="free" />
      </>,
    );
    await waitFor(() =>
      expect(
        screen.getAllByText(/Starting practice costs 9 coins/).length,
      ).toBeGreaterThan(0),
    );
    expect(
      screen.getByText(/Starting a practice session costs 9 coins/),
    ).toBeInTheDocument();
  });

  it("prints the prices in Vietnamese", async () => {
    prices(6, 3, 4);
    mount(
      <InformationArticles ids={["practice", "recruitment", "avatar"]} />,
      "vi",
    );
    expect(await screen.findByText("Luyện tập · 6 coin")).toBeInTheDocument();
    expect(screen.getByText("Tuyển dụng · 3 coin mỗi lượt")).toBeVisible();
    expect(screen.getByText("Lưu avatar · 4 coin mỗi chỗ")).toBeVisible();
  });
});

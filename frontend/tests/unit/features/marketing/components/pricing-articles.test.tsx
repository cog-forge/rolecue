import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LegalContent } from "@/features/marketing/components/legal-content";
import { PricingArticles } from "@/features/marketing/components/pricing-articles";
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
  it("shows the default prices until the live ones arrive", async () => {
    let arrive: (value: unknown) => void = () => {};
    mocks.get.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    mount(<PricingArticles />);
    expect(screen.getByText("Practice · 5 coins")).toBeInTheDocument();
    expect(
      screen.getByText("Recruitment · 5 coins per slot"),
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
    mount(<PricingArticles />);
    expect(await screen.findByText("Practice · 7 coins")).toBeInTheDocument();
    expect(screen.getByText("Recruitment · 2 coins per slot")).toBeVisible();
    expect(screen.getByText("Avatar storage · 1 coin per slot")).toBeVisible();
    expect(
      screen.getByText(
        /A practice session costs 7 coins, charged when it starts/,
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        /Recruiters fund interview slots in advance at 2 coins each/,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/\b5 coins\b/)).toBeNull();
  });

  it("says free, not 0 coins, when an Admin makes practice free", async () => {
    prices(0, 2, 1);
    mount(
      <>
        <PricingArticles />
        <FaqAnswer id="free" />
      </>,
      "vi",
    );
    expect(await screen.findByText("Luyện tập · miễn phí")).toBeVisible();
    expect(
      screen.getByText(/Bắt đầu một buổi luyện tập không mất xu/),
    ).toBeVisible();
    expect(screen.queryByText(/\b0 xu\b/)).toBeNull();
  });

  it("states the practice price in the terms and the FAQ too", async () => {
    prices(9, 1, 1);
    mount(
      <>
        <LegalContent kind="terms" />
        <FaqAnswer id="free" />
      </>,
    );
    await waitFor(() =>
      expect(
        screen.getAllByText(/A practice session costs 9 coins/).length,
      ).toBeGreaterThan(0),
    );
    expect(
      screen.getByText(/Starting a practice session costs 9 coins/),
    ).toBeInTheDocument();
  });

  it("prints the prices in Vietnamese", async () => {
    prices(6, 3, 4);
    mount(<PricingArticles />, "vi");
    expect(await screen.findByText("Luyện tập · 6 xu")).toBeInTheDocument();
    expect(screen.getByText("Tuyển dụng · 3 xu mỗi lượt")).toBeVisible();
    expect(screen.getByText("Lưu avatar · 4 xu mỗi chỗ")).toBeVisible();
  });
});

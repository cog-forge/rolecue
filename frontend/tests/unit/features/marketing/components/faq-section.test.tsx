import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { expect, it, vi } from "vitest";
import { FaqSection } from "@/features/marketing/components/faq-section";

vi.mock("@/lib/pricing/use-public-prices", () => ({
  usePriceCopyValues: () => ({ practice: 5, interviewSlot: 1, avatarSlot: 1 }),
}));

it("answers the first question from the start", () => {
  renderWithIntl(<FaqSection />);
  expect(
    screen.getByRole("button", { name: "What do I need?" }),
  ).toHaveAttribute("aria-expanded", "true");
  expect(
    screen.getByText(/A job description and a microphone/),
  ).toBeInTheDocument();
});

it("opens an answer with the live price and closes it again", async () => {
  renderWithIntl(<FaqSection />);
  const question = screen.getByRole("button", {
    name: "Can I start for free?",
  });
  fireEvent.click(question);
  await waitFor(() =>
    expect(
      screen.getByText(/Each practice session costs 5 coins/),
    ).toBeVisible(),
  );
  fireEvent.click(question);
  expect(question).toHaveAttribute("aria-expanded", "false");
});

it("answers in Vietnamese", () => {
  renderWithIntl(<FaqSection />, { locale: "vi" });
  fireEvent.click(
    screen.getByRole("button", { name: "Tôi có thể bắt đầu miễn phí không?" }),
  );
  expect(screen.getByText(/Mỗi buổi luyện tốn 5 xu/)).toBeInTheDocument();
});

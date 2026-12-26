import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { beforeEach, expect, it, vi } from "vitest";
import { SessionTicket } from "@/features/marketing/components/landing/session-ticket";
import { TicketTitle } from "@/features/marketing/components/landing/ticket-title";

const prices = vi.hoisted(() => ({ practice_coins: 5 }));
vi.mock("@/lib/pricing/use-public-prices", () => ({
  usePublicPrices: () => prices,
}));
beforeEach(() => {
  prices.practice_coins = 5;
});

it("has a stub for each session the pack pays for", () => {
  renderWithIntl(
    <>
      <TicketTitle />
      <SessionTicket />
    </>,
  );
  expect(screen.getByText("One ticket, four sessions")).toBeInTheDocument();
  expect(screen.getByText("19.000 ₫")).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toHaveLength(4);
});

it("follows the live practice price", () => {
  prices.practice_coins = 10;
  renderWithIntl(
    <>
      <TicketTitle />
      <SessionTicket />
    </>,
  );
  expect(screen.getByText("One ticket, 2 sessions")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Session 2, 10 coins" }),
  ).toBeInTheDocument();
});

it("tears a stub off and puts it back", () => {
  renderWithIntl(<SessionTicket />);
  const stub = screen.getByRole("button", { name: "Session 3, 5 coins" });
  fireEvent.click(stub);
  expect(stub).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(stub);
  expect(stub).toHaveAttribute("aria-pressed", "false");
});

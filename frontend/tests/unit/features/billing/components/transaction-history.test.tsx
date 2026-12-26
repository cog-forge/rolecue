import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { TransactionHistory } from "@/features/billing/components/transaction-history";
import type { TransactionPage } from "@/features/billing/schemas/wallet-schema";

// jsdom has no layout, and the open list scrolls to its choice.
Element.prototype.scrollIntoView = vi.fn();

async function pickType(name: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Type" }), {
    key: "ArrowDown",
  });
  fireEvent.keyDown(await screen.findByRole("option", { name }), {
    key: "Enter",
  });
}

it("scopes filters and counts to the current page, preserving access to matching later pages", async () => {
  const props = {
    currentUserId: "user",
    isLoading: false,
    isFetching: false,
    error: null,
    page: 1,
    onPageChange: vi.fn(),
    onRefresh: vi.fn(),
  };
  const firstPage: TransactionPage = {
    items: Array.from({ length: 20 }, (_, i) => ({
      id: `deposit-${i}`,
      to: "user",
      amount: 100,
      currency: "COIN",
      status: "success",
      payos_order_code: i + 1,
    })),
    total: 21,
    page: 1,
    page_size: 20,
  };
  const { rerender } = renderWithIntl(
    <TransactionHistory {...props} data={firstPage} />,
  );
  expect(screen.getByText("21 transactions")).toBeInTheDocument();
  await pickType("Coin Spending");
  expect(screen.getByRole("combobox", { name: "Type" })).toHaveTextContent(
    "Coin Spending",
  );
  expect(
    screen.getByText(
      "No spend transactions on this page. Other pages may contain matching transactions.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("0 transactions")).toBeInTheDocument();
  expect(screen.getByText("Current page only")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Show all on this page" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(props.onPageChange).toHaveBeenCalledWith(2);
  const jump = screen.getByRole("spinbutton", { name: "Jump to page" });
  const go = screen.getByRole("button", { name: "Go" });
  fireEvent.change(jump, { target: { value: "3" } });
  expect(go).toBeDisabled();
  fireEvent.change(jump, { target: { value: "2" } });
  fireEvent.click(go);
  expect(props.onPageChange).toHaveBeenCalledTimes(2);
  expect(props.onPageChange).toHaveBeenLastCalledWith(2);
  rerender(
    <TransactionHistory
      {...props}
      page={2}
      data={{
        ...firstPage,
        page: 2,
        items: [
          {
            id: "spend",
            from: "user",
            amount: 20,
            currency: "COIN",
            status: "success",
            description: "Practice",
          },
        ],
      }}
    />,
  );
  expect(screen.getByText("Practice")).toBeInTheDocument();
  expect(screen.getByText("1 transaction")).toBeInTheDocument();
});

describe("unavailable transaction dates", () => {
  it.each([undefined, "0001-01-01T00:00:00Z", "invalid"])(
    "renders a placeholder for %s",
    (created_at) => {
      renderWithIntl(
        <TransactionHistory
          currentUserId="user"
          isLoading={false}
          isFetching={false}
          error={null}
          page={1}
          onPageChange={vi.fn()}
          onRefresh={vi.fn()}
          data={{
            items: [
              {
                id: "tx",
                amount: 1,
                currency: "COIN",
                status: "pending",
                created_at,
              },
            ],
            total: 1,
            page: 1,
            page_size: 20,
          }}
        />,
      );
      expect(screen.getByText("—")).toBeInTheDocument();
      expect(screen.getByText("Pending")).not.toHaveClass("animate-pulse");
    },
  );
});

it("shows when each transaction happened in the viewer's local time", () => {
  const createdAt = "2026-10-27T06:16:40Z";
  const expected = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(createdAt));

  renderWithIntl(
    <TransactionHistory
      currentUserId="user"
      isLoading={false}
      isFetching={false}
      error={null}
      page={1}
      onPageChange={vi.fn()}
      onRefresh={vi.fn()}
      data={{
        items: [
          {
            id: "tx",
            from: "user",
            amount: 20,
            currency: "COIN",
            status: "success",
            description: "Practice",
            created_at: createdAt,
          },
        ],
        total: 1,
        page: 1,
        page_size: 20,
      }}
    />,
  );

  const time = screen.getByText(expected);
  expect(time.tagName).toBe("TIME");
  expect(time).toHaveAttribute("datetime", createdAt);
});

describe("what each row says", () => {
  const base = {
    currentUserId: "user",
    isLoading: false,
    isFetching: false,
    error: null,
    page: 1,
    onPageChange: vi.fn(),
    onRefresh: vi.fn(),
  };

  it("labels received and spent coins and filters out unposted transactions from both directions", async () => {
    renderWithIntl(
      <TransactionHistory
        {...base}
        data={{
          items: [
            {
              id: "refund",
              to: "user",
              amount: 10,
              currency: "COIN",
              status: "success",
              description: "Refund",
            },
            {
              id: "spend",
              from: "user",
              amount: 20,
              currency: "COIN",
              status: "success",
              description: "Purchase",
            },
            {
              id: "pending",
              to: "user",
              amount: 30,
              currency: "COIN",
              status: "pending",
              payos_order_code: 123,
            },
          ],
          total: 3,
          page: 1,
          page_size: 20,
        }}
      />,
    );
    const incoming = { name: "+10 Coins · Coins in" };
    const outgoing = { name: "-20 Coins · Coins out" };
    const pending = { name: "30 Coins when paid" };
    expect(screen.getByRole("cell", incoming)).toBeInTheDocument();
    expect(screen.getByRole("cell", outgoing)).toBeInTheDocument();
    expect(screen.getByRole("cell", pending)).toBeInTheDocument();
    await pickType("Coins in");
    expect(screen.getByRole("cell", incoming)).toBeInTheDocument();
    expect(screen.queryByRole("cell", outgoing)).not.toBeInTheDocument();
    expect(screen.queryByRole("cell", pending)).not.toBeInTheDocument();
    // "Coins out" would list the same single row, so only the kind is offered.
    await pickType("Coin Spending");
    expect(screen.getByRole("cell", outgoing)).toBeInTheDocument();
    expect(screen.queryByRole("cell", incoming)).not.toBeInTheDocument();
    expect(screen.queryByRole("cell", pending)).not.toBeInTheDocument();
  });

  it("names ledger rows by what happened, without internal IDs", () => {
    renderWithIntl(
      <TransactionHistory
        {...base}
        data={{
          items: [
            {
              id: "spend",
              from: "user",
              to: "system",
              amount: 5,
              currency: "COIN",
              status: "success",
              description:
                "Practice interview 5c1f2e8a-0000-4000-8000-000000000001",
            },
          ],
          total: 1,
          page: 1,
          page_size: 20,
        }}
      />,
    );
    expect(screen.getByText("Practice interview")).toBeInTheDocument();
    expect(screen.queryByText(/5c1f2e8a/)).not.toBeInTheDocument();
  });

  it("does not show coins for a top-up that was never paid", () => {
    renderWithIntl(
      <TransactionHistory
        {...base}
        data={{
          items: [
            {
              id: "failed",
              to: "user",
              amount: 200,
              currency: "VND",
              status: "failed",
              description: "Deposit: Plus (200000 VND)",
              payos_order_code: 191000004,
            },
          ],
          total: 1,
          page: 1,
          page_size: 20,
        }}
      />,
    );
    expect(screen.getByText("Plus pack")).toBeInTheDocument();
    expect(
      screen.getByRole("cell", { name: "No coins added" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("+200")).not.toBeInTheDocument();
  });
});

describe("marketplace trade directions", () => {
  it.each(["en", "vi"] as const)(
    "labels a seller's income and Refund Bot as a trade in %s",
    (locale) => {
      renderWithIntl(
        <TransactionHistory
          currentUserId="seller"
          isLoading={false}
          isFetching={false}
          error={null}
          page={1}
          onPageChange={vi.fn()}
          onRefresh={vi.fn()}
          data={{
            items: [
              {
                id: "sale",
                from: "buyer",
                to: "seller",
                amount: 20,
                currency: "COIN",
                status: "success",
                description: "Refund Bot",
              },
            ],
            total: 1,
            page: 1,
            page_size: 20,
          }}
        />,
        { locale },
      );
      expect(
        screen.getByText(
          locale === "en"
            ? "Marketplace sale · received"
            : "Bán avatar · đã nhận",
        ),
      ).toBeVisible();
      expect(
        screen.getByText(locale === "en" ? "Trade" : "Giao dịch chợ avatar", {
          selector: "[data-slot=badge]",
        }),
      ).toBeVisible();
      expect(screen.getByText("Refund Bot")).toBeVisible();
      expect(screen.getByText("+20")).toBeVisible();
    },
  );
  it("labels a buyer's payment as spent even when the listing name contains refund", () => {
    renderWithIntl(
      <TransactionHistory
        currentUserId="buyer"
        isLoading={false}
        isFetching={false}
        error={null}
        page={1}
        onPageChange={vi.fn()}
        onRefresh={vi.fn()}
        data={{
          items: [
            {
              id: "purchase",
              from: "buyer",
              to: "seller",
              amount: 20,
              currency: "COIN",
              status: "success",
              description: "Refund Bot",
            },
          ],
          total: 1,
          page: 1,
          page_size: 20,
        }}
      />,
    );
    expect(screen.getByText("Marketplace purchase · spent")).toBeVisible();
    expect(screen.getByText("-20")).toBeVisible();
  });
});

describe("status affordance, empty CTA and WCAG 2.5.3 refresh label", () => {
  it("renders distinct icon + text status badges and exposes empty-ledger Add coins CTA", () => {
    const onAddCoins = vi.fn();
    const { rerender } = renderWithIntl(
      <TransactionHistory
        currentUserId="user"
        isLoading={false}
        isFetching={false}
        error={null}
        page={1}
        onPageChange={vi.fn()}
        onRefresh={vi.fn()}
        onAddCoins={onAddCoins}
        data={{ items: [], total: 0, page: 1, page_size: 20 }}
      />,
    );
    const cta = screen.getByRole("button", { name: "Add your first coins" });
    fireEvent.click(cta);
    expect(onAddCoins).toHaveBeenCalledTimes(1);

    rerender(
      <TransactionHistory
        currentUserId="user"
        isLoading={false}
        isFetching={true}
        error={null}
        page={1}
        onPageChange={vi.fn()}
        onRefresh={vi.fn()}
        onAddCoins={onAddCoins}
        data={{
          items: [
            {
              id: "ok",
              to: "user",
              amount: 10,
              currency: "COIN",
              status: "success",
              description: "Deposit",
            },
            {
              id: "fail",
              to: "user",
              amount: 10,
              currency: "COIN",
              status: "failed",
              description: "Deposit",
            },
          ],
          total: 2,
          page: 1,
          page_size: 20,
        }}
      />,
    );
    // While fetching, accessible name matches visible "Refreshing…" label.
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
    // Status badges contain an SVG icon alongside text.
    const successBadge = screen
      .getByText("Success")
      .closest("[data-slot=badge]");
    expect(successBadge?.querySelector("svg")).toBeTruthy();
    const failedBadge = screen.getByText("Failed").closest("[data-slot=badge]");
    expect(failedBadge?.querySelector("svg")).toBeTruthy();
  });
});

describe("transaction filters", () => {
  const show = (items: TransactionPage["items"]) =>
    renderWithIntl(
      <TransactionHistory
        currentUserId="user"
        isLoading={false}
        isFetching={false}
        error={null}
        page={1}
        onPageChange={vi.fn()}
        onRefresh={vi.fn()}
        data={{ items, total: items.length, page: 1, page_size: 20 }}
      />,
    );
  const topup = (id: string) => ({
    id,
    to: "user",
    amount: 100,
    currency: "COIN" as const,
    status: "success" as const,
    payos_order_code: 7,
  });

  it("shows the ID of every transaction", () => {
    show([topup("tx-1"), topup("tx-2")]);
    expect(screen.getAllByText("Transaction ID")).toHaveLength(2);
    expect(screen.getByText("tx-1")).toBeInTheDocument();
    expect(screen.getByText("tx-2")).toBeInTheDocument();
  });

  it("leaves out a type that lists the same rows as an earlier one", async () => {
    show([topup("tx-1")]);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Type" }), {
      key: "ArrowDown",
    });
    await screen.findByRole("option", { name: "All Transactions" });
    // Every row is a top-up that came in, so "Top-ups" and "Coins in" would repeat "All".
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual([
      "All Transactions",
      "Coin Spending",
      "Marketplace trades",
      "Coins out",
    ]);
  });
});

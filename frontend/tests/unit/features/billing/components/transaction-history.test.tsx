import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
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

// The API filters and searches; the list reports the choice and shows what came back.
const filterProps = {
  search: "",
  onSearchChange: vi.fn(),
  filter: "all" as const,
  onFilterChange: vi.fn(),
};

it("reports the chosen type and the typed search, and pages through the results", async () => {
  const props = {
    ...filterProps,
    onSearchChange: vi.fn(),
    onFilterChange: vi.fn(),
    currentUserId: "user",
    isLoading: false,
    isFetching: false,
    error: null,
    page: 1,
    onPageChange: vi.fn(),
    onRefresh: vi.fn(),
  };
  const data: TransactionPage = {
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
    <TransactionHistory {...props} data={data} />,
  );
  expect(screen.getByText("21 transactions")).toBeInTheDocument();
  await pickType("Coin Spending");
  expect(props.onFilterChange).toHaveBeenCalledWith("spend");
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "slots" },
  });
  await waitFor(() =>
    expect(props.onSearchChange).toHaveBeenCalledWith("slots"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(props.onPageChange).toHaveBeenCalledWith(2);
  rerender(
    <TransactionHistory
      {...filterProps}
      {...props}
      search="slots"
      data={{ items: [], total: 0, page: 1, page_size: 20 }}
    />,
  );
  expect(
    screen.getByText("No transaction matches your search."),
  ).toBeInTheDocument();
});

describe("unavailable transaction dates", () => {
  it.each([undefined, "0001-01-01T00:00:00Z", "invalid"])(
    "renders a placeholder for %s",
    (created_at) => {
      renderWithIntl(
        <TransactionHistory
          {...filterProps}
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
      {...filterProps}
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

  it("labels received and spent coins and shows unposted ones as pending", async () => {
    renderWithIntl(
      <TransactionHistory
        {...filterProps}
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
  });
});

describe("transaction filters", () => {
  const show = (items: TransactionPage["items"]) =>
    renderWithIntl(
      <TransactionHistory
        {...filterProps}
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
});

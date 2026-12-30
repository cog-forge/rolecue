import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AddCoinsDialog } from "@/features/billing/components/wallet-purchase";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));

const userId = "11111111-1111-4111-8111-111111111111";
const packageId = "33333333-3333-4333-8333-333333333333";
const preflight =
  "/interviews/new/preflight?roleProfileId=22222222-2222-4222-8222-222222222222";

function renderDialog(returnPath?: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <AddCoinsDialog
        open
        onOpenChange={() => {}}
        userId={userId}
        role="candidate"
        returnPath={returnPath}
      />
    </QueryClientProvider>,
  );
}

async function buy() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Buy Pro Pack with PayOS" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Buy now" }));
  await waitFor(() => expect(mocks.post).toHaveBeenCalled());
  return mocks.post.mock.calls[0][1];
}

beforeEach(() => {
  vi.stubGlobal("location", { origin: "http://localhost:3000", href: "" });
  mocks.get.mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          id: packageId,
          name: "Pro Pack",
          price_usd_cents: 100000,
          coin_amount: 250,
          is_active: true,
        },
      ],
    },
  });
  mocks.post.mockResolvedValue({
    data: {
      success: true,
      data: {
        checkout_url: "https://pay.payos.vn/checkout",
        order_code: 100300,
        amount: 100000,
        coin_amount: 250,
        transaction_id: "tx-new",
      },
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function checkoutResponse(checkout_url: string) {
  return {
    data: {
      success: true,
      data: {
        checkout_url,
        order_code: 100300,
        amount: 100000,
        coin_amount: 250,
        transaction_id: "tx-new",
      },
    },
  };
}

it("asks for confirmation before creating a PayOS order and cancels cleanly", async () => {
  renderDialog();
  fireEvent.click(
    await screen.findByRole("button", { name: "Buy Pro Pack with PayOS" }),
  );
  expect(
    await screen.findByText("Are you sure you want to buy this package?"),
  ).toBeInTheDocument();
  expect(screen.getByText(/Pro Pack: 250 coins/)).toBeInTheDocument();
  expect(
    screen.getByText("You will be redirected to PayOS."),
  ).toBeInTheDocument();
  expect(mocks.post).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(
      screen.queryByText("Are you sure you want to buy this package?"),
    ).not.toBeInTheDocument(),
  );
  expect(mocks.post).not.toHaveBeenCalled();
});

it("follows the checkout URL when it is on the PayOS host", async () => {
  renderDialog();
  await buy();
  await waitFor(() =>
    expect(window.location.href).toBe("https://pay.payos.vn/checkout"),
  );
});

it.each([
  "https://evil.example/checkout",
  "http://pay.payos.vn/checkout",
  "javascript:alert(1)",
  "https://pay.payos.vn@evil.example/checkout",
])("never navigates to an untrusted checkout URL (%s)", async (url) => {
  mocks.post.mockResolvedValue(checkoutResponse(url));
  renderDialog();
  await buy();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Buy now" })).toBeEnabled(),
  );
  expect(window.location.href).toBe("");
});

it("returns PayOS to the screen that asked for coins, keeping its own query", async () => {
  renderDialog(preflight);
  expect(await buy()).toEqual({
    package_id: packageId,
    return_url: `http://localhost:3000${preflight}&status=success`,
    cancel_url: `http://localhost:3000${preflight}&cancel=true`,
  });
});

it.each(["//evil.example/steal", "/\\evil.example", "https://evil.example/"])(
  "falls back to Billing for a return path that would leave the site (%s)",
  async (returnPath) => {
    renderDialog(returnPath);
    expect(await buy()).toMatchObject({
      return_url: "http://localhost:3000/billing?status=success",
    });
  },
);

it("keeps visible label inside aria-label (WCAG 2.5.3) and uses primary foreground contrast on the featured package card", async () => {
  mocks.get.mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          id: packageId,
          name: "Starter Pack",
          price_usd_cents: 50000,
          coin_amount: 100,
          is_active: true,
        },
        {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Pro Pack",
          price_usd_cents: 100000,
          coin_amount: 250,
          is_active: true,
        },
      ],
    },
  });
  renderDialog();
  const proButton = await screen.findByRole("button", {
    name: "Buy Pro Pack with PayOS",
  });
  // Visible text "Buy" must be contained in the accessible name.
  expect(proButton).toHaveTextContent("Buy");
  const featuredCard = proButton.closest("[data-slot=card]");
  expect(featuredCard).toHaveClass("bg-primary", "text-primary-foreground");
  expect(featuredCard).not.toHaveClass("text-black");
});

it("offers a retry action in the empty packages state", async () => {
  mocks.get.mockResolvedValue({
    data: { success: true, data: [] },
  });
  renderDialog();
  expect(await screen.findByText("No packages available")).toBeInTheDocument();
  const retry = screen.getByRole("button", { name: "Retry loading packages" });
  expect(retry).toBeEnabled();
  fireEvent.click(retry);
  await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
});

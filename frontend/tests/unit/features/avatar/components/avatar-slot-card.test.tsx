import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import { AvatarSlotCard } from "@/features/avatar/components/avatar-slot-card";
import type { Avatar } from "@/features/avatar/schemas/avatar-schema";

const listing = "22222222-2222-4222-8222-222222222222";
const avatar: Avatar = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Nam",
  personality: "Calm",
  created_at: "2026-09-18T00:00:00Z",
  updated_at: "2026-09-18T00:00:00Z",
};

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

function mount(over: Partial<Avatar>, canSell = false) {
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <ul>
        <AvatarSlotCard
          avatar={{ ...avatar, ...over }}
          userId="user"
          index={0}
          onOpen={vi.fn()}
          onDelete={vi.fn()}
          canSell={canSell}
        />
      </ul>
    </QueryClientProvider>,
  );
}

it("offers to sell an avatar that can be sold", () => {
  mount({}, true);
  expect(screen.getByRole("link", { name: "Sell Nam" })).toHaveAttribute(
    "href",
    `/marketplace/my-listings/new?avatar=${avatar.id}`,
  );
});

it("opens the listing of an avatar that is on the Marketplace", () => {
  mount({ listing: { id: listing, status: "active" } });
  expect(screen.getByRole("link", { name: "Listing: Live" })).toHaveAttribute(
    "href",
    `/marketplace/my-listings/${listing}`,
  );
});

it("says why a bought avatar cannot be sold", () => {
  mount({ purchased: true });
  expect(screen.getByText(/can't be sold again/)).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
});

import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { listingId } from "@tests/fixtures/marketplace";
import { ListingPreview } from "@/features/marketplace/components/marketplace-shared";

vi.mock("@/lib/api/config", () => ({
  getApiBaseUrl: () => "http://localhost:8080",
}));

const path = `/marketplace/my-listings/${listingId}/preview`;
const url = `http://localhost:8080${path}`;

describe("ListingPreview", () => {
  it("shows the unavailable note and asks nothing when there is no heal", () => {
    renderWithIntl(<ListingPreview path={path} title="Refund Bot" />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByText("Image preview unavailable")).toBeVisible();
  });
  it("heals a missing image once and then loads it under a new URL", async () => {
    let finish: (stored: boolean) => void = () => undefined;
    const heal = vi.fn(
      () => new Promise<boolean>((resolve) => (finish = resolve)),
    );
    renderWithIntl(
      <ListingPreview path={path} title="Refund Bot" heal={heal} />,
    );
    expect(screen.getByRole("img")).toHaveAttribute("src", url);
    fireEvent.error(screen.getByRole("img"));
    expect(await screen.findByText("Preparing preview…")).toBeVisible();
    expect(heal).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
    await waitFor(() =>
      expect(screen.getByRole("img")).toHaveAttribute("src", `${url}?v=1`),
    );
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByText("Image preview unavailable")).toBeVisible();
    expect(heal).toHaveBeenCalledTimes(1);
  });
  it("falls back to the note when the heal could not store an image", async () => {
    const heal = vi.fn(() => Promise.resolve(false));
    renderWithIntl(
      <ListingPreview path={path} title="Refund Bot" heal={heal} />,
    );
    fireEvent.error(screen.getByRole("img"));
    expect(await screen.findByText("Image preview unavailable")).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
  });
  it("does not heal a listing that loads", () => {
    const heal = vi.fn(() => Promise.resolve(true));
    renderWithIntl(
      <ListingPreview path={path} title="Refund Bot" heal={heal} />,
    );
    expect(heal).not.toHaveBeenCalled();
  });
});

import { useState } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { choosePlace } from "@tests/helpers/choose-place";
import { renderWithIntl } from "@tests/helpers/intl";
import { PlaceField } from "@/features/locations/place-field";
import {
  findPlace,
  PROVINCES,
  usePlaceName,
} from "@/features/locations/places";

vi.mock("@/lib/api/client", () => ({
  apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [] } }) },
}));

const changed = vi.fn();
function Field({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <QueryClientProvider client={new QueryClient()}>
      <label htmlFor="place">Location</label>
      <PlaceField
        id="place"
        userId="user"
        value={value}
        onChange={(next) => {
          changed(next);
          setValue(next);
        }}
      />
    </QueryClientProvider>
  );
}
const list = () => screen.getByRole("combobox", { name: "Location" });
const typed = () => screen.queryByLabelText("Name of the workplace");

describe("places", () => {
  it("has the 34 provinces and cities of today, and names every former one once", () => {
    expect(new Set(PROVINCES.map(({ name }) => name)).size).toBe(34);
    const merged = PROVINCES.flatMap((province) => province.merged ?? []);
    expect(new Set(merged).size).toBe(29);
    // 34 of today and 29 former names make the 63 there were.
    expect(PROVINCES.length + merged.length).toBe(63);
  });

  it("knows other spellings of a listed place, and leaves everything else alone", () => {
    for (const text of ["TP. HCM", "Ho Chi Minh City", "sài gòn", "hcmc"])
      expect(findPlace(text)).toBe("Hồ Chí Minh");
    expect(findPlace(" ha noi ")).toBe("Hà Nội");
    expect(findPlace("Da Nang")).toBe("Đà Nẵng");
    expect(findPlace("Làm việc từ xa")).toBe("Remote");
    for (const text of ["", "Quận 1, TP. HCM", "Bình Dương", "Singapore"])
      expect(findPlace(text)).toBeNull();
  });

  it("says remote work in the reader's language", () => {
    function Shown() {
      const placeName = usePlaceName();
      return (
        <p>{[placeName("Remote"), placeName("Hà Nội"), placeName(null)]}</p>
      );
    }
    renderWithIntl(<Shown />, { locale: "vi" });
    expect(screen.getByText("Làm việc từ xaHà Nội")).toBeInTheDocument();
  });
});

describe("PlaceField", () => {
  it("finds a place without its accents, by a short name and by a former province", async () => {
    renderWithIntl(<Field />);
    await choosePlace("Hà Nội");
    expect(changed).toHaveBeenLastCalledWith("Hà Nội");
    expect(list()).toHaveTextContent("Hà Nội");
    fireEvent.click(list());
    const search = screen.getByPlaceholderText("Search a province or city…");
    for (const [query, place] of [
      ["da nang", "Đà Nẵng"],
      ["hcm", "Hồ Chí Minh"],
      ["binh duong", "Hồ Chí Minh"],
      ["saigon", "Hồ Chí Minh"],
      ["hanoi", "Hà Nội"],
      ["từ xa", "Remote"],
    ]) {
      fireEvent.change(search, { target: { value: query } });
      const options = screen.getAllByRole("option");
      expect(options).toHaveLength(2);
      expect(options[0]).toHaveTextContent(place);
      expect(options[1]).toHaveTextContent("Other");
    }
    fireEvent.change(search, { target: { value: "Singapore" } });
    expect(screen.getByText("No place matches.")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("asks for the name after Other, and drops it when a listed place is chosen", async () => {
    renderWithIntl(<Field initial="Hà Nội" />);
    expect(typed()).toBeNull();
    await choosePlace("Other");
    expect(changed).toHaveBeenLastCalledWith("");
    fireEvent.change(typed()!, { target: { value: "Singapore" } });
    expect(changed).toHaveBeenLastCalledWith("Singapore");
    // Typing the name of a listed place does not close the field under the person's hands.
    fireEvent.change(typed()!, { target: { value: "Huế" } });
    expect(typed()).toHaveValue("Huế");
    await choosePlace("Remote");
    expect(changed).toHaveBeenLastCalledWith("Remote");
    expect(typed()).toBeNull();
  });

  it("keeps an address a posting already has, under Other", async () => {
    const address = "F-Town 3, TP. Thủ Đức, TP. Hồ Chí Minh";
    renderWithIntl(<Field initial={address} />);
    expect(list()).toHaveTextContent("Other");
    expect(typed()).toHaveValue(address);
    await choosePlace("Other");
    expect(typed()).toHaveValue(address);
  });
});

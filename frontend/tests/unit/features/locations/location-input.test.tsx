import { it, vi, expect } from "vitest";
import { useState } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocationInput } from "@/features/locations/location-input";
const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ apiClient: { get } }));
function Example() {
  const [value, setValue] = useState("");
  return (
    <LocationInput
      id="place"
      userId="user"
      scope="job-board"
      value={value}
      onValueChange={setValue}
    />
  );
}
it("debounces, selects by keyboard and preserves unmatched text", async () => {
  get
    .mockResolvedValueOnce({ data: { data: ["New York"] } })
    .mockResolvedValueOnce({ data: { data: [] } });
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <Example />
    </QueryClientProvider>,
  );
  const field = screen.getByRole("combobox");
  for (const value of ["n", "ne", "new"])
    fireEvent.change(field, { target: { value } });
  expect(get).not.toHaveBeenCalled();
  await screen.findByRole("option", { name: "New York" });
  expect(get).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(field, { key: "ArrowDown" });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(field).toHaveValue("New York");
  fireEvent.change(field, { target: { value: "My town" } });
  await screen.findByText(/No matching locations/);
  fireEvent.blur(field);
  expect(field).toHaveValue("My town");
});

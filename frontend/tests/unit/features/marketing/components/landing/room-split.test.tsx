import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { expect, it } from "vitest";
import { RoomSplit } from "@/features/marketing/components/landing/room-split";

it("moves the line between the two rooms", () => {
  const { container } = renderWithIntl(<RoomSplit />);
  const slider = screen.getByRole("slider", {
    name: "Drag to change the room",
  });
  expect(slider).toHaveValue("50");
  fireEvent.change(slider, { target: { value: "80", valueAsNumber: 80 } });
  expect(slider).toHaveAttribute("aria-valuetext", "80% Executive room");
  expect(container.firstElementChild).toHaveStyle({ "--share": "80%" });
});

it("names and describes both rooms", () => {
  renderWithIntl(<RoomSplit />);
  expect(screen.getByText("Executive")).toBeInTheDocument();
  expect(screen.getByText("Silicon Valley")).toBeInTheDocument();
  expect(screen.getAllByRole("img")).toHaveLength(2);
});

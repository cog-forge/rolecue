import { fireEvent, screen } from "@testing-library/react";
import { Toolbar } from "radix-ui";
import { expect, it, vi } from "vitest";
import { RoomReverseDone } from "@/features/interview/components/room-reverse";
import { renderWithIntl } from "@tests/helpers/intl";

it("ends the phase on a click, but not while the connection is down", () => {
  const onDone = vi.fn();
  const bar = (disabled: boolean) => (
    <Toolbar.Root>
      <RoomReverseDone disabled={disabled} onDone={onDone} />
    </Toolbar.Root>
  );
  const { rerender } = renderWithIntl(bar(true));
  const button = screen.getByRole("button", { name: "No more questions" });
  expect(button).toBeDisabled();
  rerender(bar(false));
  fireEvent.click(button);
  expect(onDone).toHaveBeenCalledTimes(1);
});

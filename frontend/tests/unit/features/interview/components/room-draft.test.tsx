import { fireEvent, screen } from "@testing-library/react";
import { Toolbar } from "radix-ui";
import { describe, expect, it, vi } from "vitest";
import { RoomDraft } from "@/features/interview/components/room-draft";
import { renderWithIntl } from "@tests/helpers/intl";

function mount(patch: Partial<Parameters<typeof RoomDraft>[0]> = {}) {
  const actions = {
    onConfirm: vi.fn(),
    onReplace: vi.fn(),
    onAppend: vi.fn(),
  };
  renderWithIntl(
    <Toolbar.Root aria-label="Controls">
      <RoomDraft
        transcript="I build APIs."
        lowConfidence={false}
        canAddMore
        disabled={false}
        {...actions}
        {...patch}
      />
    </Toolbar.Root>,
  );
  const button = (name: string) => screen.getByRole("button", { name });
  return { actions, button };
}

describe("RoomDraft", () => {
  it("shows what was heard with the three actions", () => {
    const { actions, button } = mount();
    expect(screen.getByText("I build APIs.")).toBeVisible();
    fireEvent.click(button("Confirm answer"));
    fireEvent.click(button("Record again"));
    fireEvent.click(button("Add more"));
    expect(actions.onConfirm).toHaveBeenCalledOnce();
    expect(actions.onReplace).toHaveBeenCalledOnce();
    expect(actions.onAppend).toHaveBeenCalledOnce();
  });

  it("never counts or blocks recordings", () => {
    const { button } = mount();
    expect(button("Record again")).toBeEnabled();
    expect(button("Add more")).toBeEnabled();
    expect(screen.queryByText(/recordings? left/i)).not.toBeInTheDocument();
  });

  it("offers a retake for low confidence while leaving confirmation available", () => {
    const { button } = mount({ lowConfidence: true });
    expect(screen.getByRole("status")).toHaveTextContent(
      "record again if needed",
    );
    expect(button("Confirm answer")).toBeEnabled();
    expect(button("Record again")).toBeEnabled();
  });

  it("cannot add to a full-length answer", () => {
    const { button } = mount({ canAddMore: false });
    expect(button("Add more")).toBeDisabled();
    expect(button("Record again")).toBeEnabled();
  });
});

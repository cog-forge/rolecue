import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RoomEditor } from "@/features/interview/components/room-editor";
import { MAX_ANSWER_TEXT_LENGTH } from "@/features/interview/transport/protocol";
import { renderWithIntl } from "@tests/helpers/intl";

function mount(patch: Partial<Parameters<typeof RoomEditor>[0]> = {}) {
  const actions = { onChange: vi.fn(), onSend: vi.fn() };
  renderWithIntl(
    <RoomEditor
      question="Why Go?"
      value="I build APIs."
      disabled={false}
      {...actions}
      {...patch}
    />,
  );
  return { ...actions, field: screen.getByLabelText("Your answer") };
}

describe("RoomEditor", () => {
  it("lets the Candidate change what was heard, under the question", () => {
    const { field, onChange } = mount();
    expect(screen.getByText("Why Go?")).toBeVisible();
    expect(field).toHaveValue("I build APIs.");
    fireEvent.change(field, { target: { value: "I built APIs." } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("I built APIs.");
  });

  it("sends on Enter and Ctrl/Cmd+Enter, keeps Shift+Enter for a newline, and ignores IME, repeat or blank input", () => {
    const { field, onSend } = mount();
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(field, { key: "Enter", repeat: true });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true, repeat: true });
    fireEvent.keyDown(field, {
      key: "Enter",
      ctrlKey: true,
      isComposing: true,
    });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });
    expect(onSend).toHaveBeenCalledTimes(3);
  });

  it("does not send blank text on Enter", () => {
    const blank = mount({ value: "   " });
    fireEvent.keyDown(blank.field, { key: "Enter" });
    expect(blank.onSend).not.toHaveBeenCalled();
  });

  it("does not send while disabled on Enter", () => {
    const locked = mount({ disabled: true });
    fireEvent.keyDown(locked.field, { key: "Enter" });
    expect(locked.onSend).not.toHaveBeenCalled();
  });

  it("tells a screen reader when some words may be wrong", () => {
    const { field } = mount({ unsure: true });
    expect(field).toHaveAccessibleDescription(/Some words may be wrong/);
  });

  it("cannot be changed while it is locked", () => {
    const { field } = mount({ disabled: true });
    expect(field).toHaveAttribute("readonly");
    expect(screen.queryByText(/characters/)).toBeNull();
  });

  it("counts near the limit only", () => {
    mount({ value: "a".repeat(MAX_ANSWER_TEXT_LENGTH - 10) });
    expect(screen.getByText(/characters/)).toBeVisible();
  });
});

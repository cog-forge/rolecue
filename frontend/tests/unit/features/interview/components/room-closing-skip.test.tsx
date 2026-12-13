import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RoomClosingSkip } from "@/features/interview/components/room-closing-skip";
import type { InterviewSession } from "@/features/interview/session/interview-session";
import { renderWithIntl } from "@tests/helpers/intl";

describe("RoomClosingSkip", () => {
  it("skips the closing line with one tap", () => {
    const skipClosing = vi.fn();
    renderWithIntl(
      <RoomClosingSkip
        session={{ skipClosing } as unknown as InterviewSession}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(skipClosing).toHaveBeenCalledTimes(1);
  });

  it("is labelled in Vietnamese", () => {
    renderWithIntl(
      <RoomClosingSkip
        session={{ skipClosing: vi.fn() } as unknown as InterviewSession}
      />,
      { locale: "vi" },
    );
    expect(screen.getByRole("button", { name: "Bỏ qua" })).toBeTruthy();
  });
});

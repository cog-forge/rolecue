import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { RecordingPreflight } from "@/features/interview/components/recording-preflight";

// The camera is not under test here: a camera that never starts leaves the consent box on its own.
vi.mock("@/features/interview/video/use-camera", () => ({
  useCamera: () => ({
    snapshot: {
      status: "idle",
      stream: null,
      code: null,
      requestPending: false,
    },
    start: vi.fn(),
    stop: vi.fn(),
  }),
}));

describe("the recording consent of the preflight", () => {
  const box = () => screen.getByRole("checkbox");

  it("is one unticked box, and reports consent only while it is ticked", () => {
    const onConsentChange = vi.fn();
    renderWithIntl(<RecordingPreflight onConsentChange={onConsentChange} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(box()).not.toBeChecked();
    expect(onConsentChange).not.toHaveBeenCalled();
    fireEvent.click(box());
    expect(onConsentChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(box());
    expect(onConsentChange).toHaveBeenLastCalledWith(false);
  });

  it("opens the full policy without ticking the box", () => {
    renderWithIntl(<RecordingPreflight />);
    fireEvent.click(screen.getByRole("button", { name: "policy" }));
    const dialog = screen.getByRole("dialog", {
      name: "Recording and AI Policy",
    });
    expect(dialog).toHaveTextContent(/Your camera and microphone/);
    expect(dialog).toHaveTextContent(/never rejects an application/);
    expect(dialog).toHaveTextContent(/90 days after the hiring decision/);
    expect(screen.getByRole("checkbox", { hidden: true })).not.toBeChecked();
  });

  it("shows the policy in Vietnamese", () => {
    renderWithIntl(<RecordingPreflight />, { locale: "vi" });
    fireEvent.click(screen.getByRole("button", { name: "chính sách" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /có thể yêu cầu AI phân tích/,
    );
  });
});

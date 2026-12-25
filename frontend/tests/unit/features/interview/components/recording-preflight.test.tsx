import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { RecordingPreflight } from "@/features/interview/components/recording-preflight";
import { CONSENT_VERSION } from "@/features/interview/recording/recording-consent";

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

describe("the consent boxes of the preflight", () => {
  it("start unticked, show the versioned text and explain what declining means", () => {
    const onConsentChange = vi.fn();
    renderWithIntl(<RecordingPreflight onConsentChange={onConsentChange} />);
    for (const name of [
      /I consent to this interview being recorded/,
      /I understand that the interviewer is AI/,
      /I understand that AI may analyze the recording/,
    ])
      expect(screen.getByRole("checkbox", { name })).not.toBeChecked();
    expect(
      screen.getByText(`Consent text version ${CONSENT_VERSION}`),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/the interview does not start and nothing is recorded/),
    ).toBeInTheDocument();
    expect(onConsentChange).not.toHaveBeenCalled();
  });

  it("report consent only while all three are ticked", () => {
    const onConsentChange = vi.fn();
    renderWithIntl(<RecordingPreflight onConsentChange={onConsentChange} />);
    const [recording, ai, analysis] = screen.getAllByRole("checkbox");
    fireEvent.click(recording!);
    fireEvent.click(analysis!);
    expect(onConsentChange).not.toHaveBeenCalled();
    fireEvent.click(ai!);
    expect(onConsentChange).toHaveBeenLastCalledWith(true);
    expect(
      screen.queryByText(/the interview does not start/),
    ).not.toBeInTheDocument();
    fireEvent.click(recording!);
    expect(onConsentChange).toHaveBeenLastCalledWith(false);
    expect(onConsentChange).toHaveBeenCalledTimes(2);
  });

  it("show the text in Vietnamese and no longer say only the recruiter sees the recording", () => {
    renderWithIntl(<RecordingPreflight />, { locale: "vi" });
    for (const name of [
      /Tôi đồng ý cho ghi hình, ghi âm/,
      /Tôi hiểu người phỏng vấn là AI/,
      /Tôi hiểu AI có thể phân tích bản ghi/,
    ])
      expect(screen.getByRole("checkbox", { name })).toBeInTheDocument();
    expect(screen.getByText(/có thể yêu cầu AI phân tích/)).toBeInTheDocument();
  });
});

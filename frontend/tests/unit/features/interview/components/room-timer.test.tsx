import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RoomTimer,
  formatRemaining,
  warningThresholdMs,
} from "@/features/interview/components/room-timer";
import { RoomStatus } from "@/features/interview/components/room-status";
import type { InterviewSessionView } from "@/features/interview/session/interview-session";
import { renderWithIntl } from "@tests/helpers/intl";

const start = Date.parse("2026-12-07T10:00:00Z");

function view(patch: Partial<InterviewSessionView> = {}): InterviewSessionView {
  return {
    phase: "INTERVIEWER_SPEAKING",
    connection: "connected",
    end: null,
    sessionType: "recruitment",
    position: 1,
    questionNumber: 1,
    questionCount: 3,
    answeredCount: 0,
    turn: null,
    transcript: [],
    draft: null,
    recovery: null,
    issue: null,
    sending: false,
    canResend: false,
    repeat: "idle",
    clarifying: false,
    clarifyLine: null,
    repeatLine: null,
    clarifyRemaining: null,
    clarifyStatus: "idle",
    voiceInterrupt: false,
    voiceTurn: null,
    nudge: "idle",
    nudgeLine: null,
    evaluationStatus: null,
    endReason: null,
    timeLimitSeconds: 30 * 60,
    deadlineAt: start + 30 * 60 * 1000,
    leaving: "idle",
    closing: null,
    ...patch,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start);
});
afterEach(() => vi.useRealTimers());

describe("RoomTimer", () => {
  it("formats the time left and picks a calm warning point", () => {
    expect(formatRemaining(30 * 60 * 1000)).toBe("30:00");
    expect(formatRemaining(61_500)).toBe("1:02");
    expect(formatRemaining(-1)).toBe("0:00");
    expect(formatRemaining(2 * 3600 * 1000)).toBe("2:00:00");
    expect(warningThresholdMs(30 * 60)).toBe(5 * 60 * 1000);
    expect(warningThresholdMs(60)).toBe(30 * 1000);
  });

  it("shows nothing without a limit or before the first question", () => {
    renderWithIntl(
      <>
        <RoomTimer
          view={view({
            timeLimitSeconds: null,
            deadlineAt: null,
            sessionType: "practice",
          })}
        />
        <RoomTimer view={view({ deadlineAt: null })} />
      </>,
    );
    expect(screen.queryByTestId("room-timer")).toBeNull();
  });

  it("counts down, warns near the end and never blocks an answer at zero", () => {
    const { rerender } = renderWithIntl(
      <RoomTimer view={view({ phase: "LISTENING" })} />,
    );
    const timer = screen.getByTestId("room-timer");
    expect(timer).toHaveAttribute("data-state", "running");
    expect(timer).toHaveTextContent("30:00 left");

    act(() => vi.advanceTimersByTime(25 * 60 * 1000));
    expect(timer).toHaveAttribute("data-state", "warning");
    expect(timer).toHaveTextContent("5:00 left");
    expect(screen.getByRole("status")).toHaveTextContent("almost up");

    act(() => vi.advanceTimersByTime(5 * 60 * 1000));
    expect(timer).toHaveAttribute("data-state", "up");
    expect(timer).toHaveTextContent("finishing after this answer");

    rerender(<RoomTimer view={view({ phase: "TRANSITIONING" })} />);
    expect(screen.getByTestId("room-timer")).toHaveTextContent("Time is up");
    expect(screen.getByTestId("room-timer")).not.toHaveTextContent("finishing");

    rerender(<RoomTimer view={view({ phase: "COMPLETED" })} />);
    expect(screen.queryByTestId("room-timer")).toBeNull();
  });

  it("speaks Vietnamese", () => {
    renderWithIntl(<RoomTimer view={view()} />, { locale: "vi" });
    expect(screen.getByTestId("room-timer")).toHaveTextContent("Còn 30:00");
  });
});

describe("RoomStatus time up", () => {
  const status = (
    patch: Partial<InterviewSessionView>,
    completion?: React.ReactNode,
  ) =>
    renderWithIntl(
      <RoomStatus
        view={view({ phase: "COMPLETED", ...patch })}
        playback="idle"
        onPlay={() => {}}
        onRetry={() => {}}
        completion={completion}
      />,
    );

  it("says the interviewer ended early (KAN-392)", () => {
    status({ endReason: "stopped_early", evaluationStatus: "pending" });
    expect(screen.getByRole("heading")).toHaveTextContent(
      "The interview ended early",
    );
    // The report opens on its own, so there is nothing to press.
    expect(screen.getByText(/evaluating your answers/)).toBeInTheDocument();
  });

  it("says the time is up and the answers were saved", () => {
    status({ endReason: "timed_out", evaluationStatus: "pending" });
    expect(screen.getByRole("heading")).toHaveTextContent(
      "Time is up, your answers were saved",
    );
    // The report opens on its own, so there is nothing to press.
    expect(screen.getByText(/evaluating your answers/)).toBeInTheDocument();
  });

  it("keeps the recording upload of a recruitment room under the notice", () => {
    status({ endReason: "timed_out" }, <p>Uploading the recording</p>);
    expect(screen.getByText("Uploading the recording")).toBeInTheDocument();
    expect(screen.getByRole("heading")).toHaveTextContent("Time is up");
    expect(screen.queryByRole("link", { name: "View report" })).toBeNull();
  });

  it("shows a normal completion unchanged", () => {
    status({ endReason: "completed" });
    expect(screen.getByRole("heading")).toHaveTextContent("Interview complete");
  });
});

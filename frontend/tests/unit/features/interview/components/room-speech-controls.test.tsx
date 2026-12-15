import { fireEvent, screen } from "@testing-library/react";
import { Toolbar } from "radix-ui";
import { describe, expect, it, vi } from "vitest";
import { RoomSpeechControls } from "@/features/interview/components/room-speech-controls";
import type {
  InterviewSession,
  InterviewSessionView,
} from "@/features/interview/session/interview-session";
import { TooltipProvider } from "@/components/ui/tooltip";
import { textTurn } from "../transport/fake-socket";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  VoiceInterruptContext,
  type VoiceInterruptToggle,
} from "@/features/interview/session/use-voice-interrupt";

// The Clarify button next to Repeat (KAN-414): visible whenever a question is open, one aside at a time.

function view(patch: Partial<InterviewSessionView> = {}): InterviewSessionView {
  return {
    phase: "LISTENING",
    connection: "connected",
    end: null,
    sessionType: "practice",
    position: 1,
    questionNumber: 1,
    questionCount: 3,
    answeredCount: 0,
    turn: textTurn(1),
    transcript: [],
    draft: null,
    recovery: null,
    issue: null,
    sending: false,
    canResend: false,
    repeat: "idle",
    clarifying: false,
    clarifyLine: null,
    voiceInterrupt: false,
    voiceTurn: null,
    nudge: "idle",
    nudgeLine: null,
    evaluationStatus: null,
    endReason: null,
    closing: null,
    timeLimitSeconds: null,
    deadlineAt: null,
    leaving: "idle",
    ...patch,
  };
}

function renderControls(
  patch: Partial<InterviewSessionView> = {},
  session = {
    clarifyQuestion: vi.fn(),
    repeatQuestion: vi.fn(),
    stopSpeaking: vi.fn(),
  },
) {
  renderWithIntl(
    <TooltipProvider>
      <Toolbar.Root>
        <RoomSpeechControls
          view={view(patch)}
          session={session as unknown as InterviewSession}
        />
      </Toolbar.Root>
    </TooltipProvider>,
  );
  return session;
}

describe("Clarify button", () => {
  it("is shown for an open question and asks the session", () => {
    const session = renderControls();
    fireEvent.click(
      screen.getByRole("button", { name: "Clarify the question" }),
    );
    expect(session.clarifyQuestion).toHaveBeenCalledTimes(1);
    expect(session.repeatQuestion).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Repeat question" }),
    ).toBeEnabled();
  });

  it("is shown while the interviewer is still speaking", () => {
    renderControls({ phase: "INTERVIEWER_SPEAKING" });
    expect(
      screen.getByRole("button", { name: "Clarify the question" }),
    ).toBeEnabled();
  });

  it("waits while an aside is out, and so does Repeat", () => {
    renderControls({ repeat: "requested", clarifying: true });
    expect(
      screen.getByRole("button", { name: "Clarify the question" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Repeat question" }),
    ).toBeDisabled();
  });

  it("is not offered for the greeting", () => {
    renderControls({ turn: textTurn(0, { kind: "greeting" }), position: 0 });
    expect(
      screen.queryByRole("button", { name: "Clarify the question" }),
    ).toBeNull();
  });

  it("is not offered for a reverse-question turn, but Repeat is", () => {
    renderControls({
      turn: textTurn(2, { kind: "reverse", question_number: 0 }),
      position: 2,
    });
    expect(
      screen.queryByRole("button", { name: "Clarify the question" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Repeat question" }),
    ).toBeEnabled();
  });

  it("is disabled while the connection is down", () => {
    renderControls({ connection: "reconnecting" });
    expect(
      screen.getByRole("button", { name: "Clarify the question" }),
    ).toBeDisabled();
  });
});

describe("Interrupt by voice toggle (KAN-419)", () => {
  function renderToggle(toggle: VoiceInterruptToggle | null) {
    renderWithIntl(
      <TooltipProvider>
        <VoiceInterruptContext.Provider value={toggle}>
          <Toolbar.Root>
            <RoomSpeechControls
              view={view()}
              session={
                {
                  clarifyQuestion: vi.fn(),
                  repeatQuestion: vi.fn(),
                  stopSpeaking: vi.fn(),
                } as unknown as InterviewSession
              }
            />
          </Toolbar.Root>
        </VoiceInterruptContext.Provider>
      </TooltipProvider>,
    );
  }
  const name = /^Interrupt by voice/;

  it("is a pressed toggle with the headphones hint that switches it off", () => {
    const setEnabled = vi.fn();
    renderToggle({ offered: true, enabled: true, setEnabled });
    const toggle = screen.getByRole("button", { name });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveAccessibleName(/headphones/);
    fireEvent.click(toggle);
    expect(setEnabled).toHaveBeenCalledWith(false);
  });

  it("is hidden when the room does not offer it", () => {
    renderToggle({ offered: false, enabled: true, setEnabled: vi.fn() });
    expect(screen.queryByRole("button", { name })).toBeNull();
    renderToggle(null);
    expect(screen.queryByRole("button", { name })).toBeNull();
  });
});

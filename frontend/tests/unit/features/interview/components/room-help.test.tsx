import { fireEvent, screen } from "@testing-library/react";
import { Toolbar } from "radix-ui";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RoomHelp, RoomStop } from "@/features/interview/components/room-help";
import type {
  InterviewSession,
  InterviewSessionView,
} from "@/features/interview/session/interview-session";
import { textTurn } from "../transport/fake-socket";
import { renderWithIntl } from "@tests/helpers/intl";

// Repeat, Clarify (KAN-414) and Skip (KAN-410): direct icon buttons on the toolbar with tooltips.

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
    repeatLine: null,
    clarifyRemaining: null,
    clarifyStatus: "idle",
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

function mount(
  patch: Partial<InterviewSessionView> = {},
  { skippable = true } = {},
) {
  const session = {
    clarifyQuestion: vi.fn(),
    repeatQuestion: vi.fn(),
    stopSpeaking: vi.fn(),
  };
  const onSkip = vi.fn();
  const props = {
    view: view(patch),
    session: session as unknown as InterviewSession,
  };
  renderWithIntl(
    <TooltipProvider>
      <Toolbar.Root>
        <RoomHelp {...props} onSkip={skippable ? onSkip : undefined} />
        <RoomStop {...props} />
      </Toolbar.Root>
    </TooltipProvider>,
  );
  const button = (name: string) => screen.queryByRole("button", { name });
  return { ...session, onSkip, button };
}

describe("RoomHelp", () => {
  it.each([
    ["Repeat question", "repeatQuestion"],
    ["Explain the question", "clarifyQuestion"],
    ["Skip", "onSkip"],
  ] as const)("%s does just that", (name, action) => {
    const bar = mount();
    fireEvent.click(bar.button(name)!);
    for (const other of [
      "repeatQuestion",
      "clarifyQuestion",
      "onSkip",
    ] as const)
      expect(bar[other]).toHaveBeenCalledTimes(other === action ? 1 : 0);
  });

  it("explains while the interviewer still speaks, but passes only an open question", () => {
    const { button } = mount({ phase: "INTERVIEWER_SPEAKING" });
    expect(button("Explain the question")).not.toBeDisabled();
    expect(button("Skip")).toBeDisabled();
  });

  it("disables Explain the question when clarifications are exhausted", () => {
    const { button } = mount({
      clarifyRemaining: 0,
      clarifyStatus: "exhausted",
    });
    expect(button("Explain the question")).toBeDisabled();
    expect(button("Repeat question")).not.toBeDisabled();
  });

  it.each([
    ["an explanation is on its way", { repeat: "requested", clarifying: true }],
    ["the connection is down", { connection: "reconnecting" }],
  ] as [string, Partial<InterviewSessionView>][])(
    "waits while %s",
    (_, patch) => {
      const { button } = mount(patch);
      for (const name of ["Repeat question", "Explain the question", "Skip"])
        expect(button(name)).toBeDisabled();
    },
  );

  it("is not there for the greeting", () => {
    const { button } = mount({
      turn: textTurn(0, { kind: "greeting" }),
      position: 0,
    });
    expect(button("Repeat question")).toBeNull();
    expect(button("Explain the question")).toBeNull();
    expect(button("Skip")).toBeNull();
  });

  it("only repeats in the phase where the Candidate asks", () => {
    const { button } = mount(
      {
        turn: textTurn(2, { kind: "reverse", question_number: 0 }),
        position: 2,
      },
      { skippable: false },
    );
    expect(button("Repeat question")).not.toBeDisabled();
    expect(button("Explain the question")).toBeNull();
    expect(button("Skip")).toBeNull();
  });
});

describe("RoomStop", () => {
  it("shows up only while the interviewer speaks", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });
  it("silences a repeat", () => {
    const { stopSpeaking } = mount({ repeat: "playing" });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stopSpeaking).toHaveBeenCalledTimes(1);
  });
});

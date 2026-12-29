import { fireEvent, screen } from "@testing-library/react";
import { Toolbar } from "radix-ui";
import { describe, expect, it, vi } from "vitest";
import { RoomHelp, RoomStop } from "@/features/interview/components/room-help";
import type {
  InterviewSession,
  InterviewSessionView,
} from "@/features/interview/session/interview-session";
import { textTurn } from "../transport/fake-socket";
import { renderWithIntl } from "@tests/helpers/intl";

// Repeat, Clarify (KAN-414) and "I don't know" (KAN-410): offered while a question is open, one at a time.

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
    <Toolbar.Root>
      <RoomHelp {...props} onSkip={skippable ? onSkip : undefined} />
      <RoomStop {...props} />
    </Toolbar.Root>,
  );
  const open = () =>
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Help with this question" }),
      { key: "Enter" },
    );
  const item = (name: string) => screen.queryByRole("menuitem", { name });
  return { ...session, onSkip, open, item };
}

describe("RoomHelp", () => {
  it.each([
    ["Repeat question", "repeatQuestion"],
    ["Explain the question", "clarifyQuestion"],
    ["I don't know", "onSkip"],
  ] as const)("%s does just that", (name, action) => {
    const menu = mount();
    menu.open();
    fireEvent.click(menu.item(name)!);
    for (const other of [
      "repeatQuestion",
      "clarifyQuestion",
      "onSkip",
    ] as const)
      expect(menu[other]).toHaveBeenCalledTimes(other === action ? 1 : 0);
  });

  it("explains while the interviewer still speaks, but passes only an open question", () => {
    const { open, item } = mount({ phase: "INTERVIEWER_SPEAKING" });
    open();
    expect(item("Explain the question")).not.toHaveAttribute("aria-disabled");
    expect(item("I don't know")).toHaveAttribute("aria-disabled", "true");
  });

  it.each([
    ["an explanation is on its way", { repeat: "requested", clarifying: true }],
    ["the connection is down", { connection: "reconnecting" }],
  ] as [string, Partial<InterviewSessionView>][])(
    "waits while %s",
    (_, patch) => {
      const { open, item } = mount(patch);
      open();
      for (const name of [
        "Repeat question",
        "Explain the question",
        "I don't know",
      ])
        expect(item(name)).toHaveAttribute("aria-disabled", "true");
    },
  );

  it("is not there for the greeting", () => {
    mount({ turn: textTurn(0, { kind: "greeting" }), position: 0 });
    expect(
      screen.queryByRole("button", { name: "Help with this question" }),
    ).toBeNull();
  });

  it("only repeats in the phase where the Candidate asks", () => {
    const { open, item } = mount(
      {
        turn: textTurn(2, { kind: "reverse", question_number: 0 }),
        position: 2,
      },
      { skippable: false },
    );
    open();
    expect(item("Repeat question")).not.toHaveAttribute("aria-disabled");
    expect(item("Explain the question")).toBeNull();
    expect(item("I don't know")).toBeNull();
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

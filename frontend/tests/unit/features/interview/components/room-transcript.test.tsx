import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RoomTranscript } from "@/features/interview/components/room-transcript";
import { renderWithIntl } from "@tests/helpers/intl";
it("renders only supplied questions and STT answers and updates a partial turn in place", () => {
  const close = vi.fn();
  const entries = [
    {
      id: "q1",
      speaker: "interviewer" as const,
      text: "How did you diagnose the latency?",
    },
    {
      id: "a1",
      speaker: "candidate" as const,
      text: "I measured the",
      partial: true,
    },
  ];
  const view = renderWithIntl(
    <RoomTranscript onClose={close} entries={entries} />,
  );
  expect(screen.getByText("How did you diagnose the latency?")).toBeVisible();
  expect(screen.getByText("Transcribing…")).toBeVisible();
  expect(screen.getByRole("log")).toHaveAttribute("aria-relevant", "additions");
  view.rerender(
    <RoomTranscript
      onClose={close}
      entries={[
        entries[0],
        {
          ...entries[1],
          text: "I measured the slow database query.",
          partial: false,
        },
      ]}
    />,
  );
  expect(screen.getByText("I measured the slow database query.")).toBeVisible();
  expect(screen.queryByText("Transcribing…")).not.toBeInTheDocument();
  expect(
    view.container.querySelectorAll('[data-message-id="a1"]'),
  ).toHaveLength(1);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close conversation" }));
  expect(close).toHaveBeenCalledTimes(1);
});
it("notes in recruitment that the answers are shared with the recruiter only", () => {
  renderWithIntl(<RoomTranscript onClose={vi.fn()} recruitment />);
  expect(
    screen.getByText("Your answers are shared with the recruiter only."),
  ).toBeVisible();
});

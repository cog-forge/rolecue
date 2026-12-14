import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Toolbar } from "radix-ui";
import { RoomReverseDone } from "@/features/interview/components/room-reverse";
import { renderWithProviders } from "../../recruiter/question-bank-v2/fixtures";

describe("RoomReverseDone", () => {
  it("tells a recruitment Candidate the questions are shared and not scored", () => {
    renderWithProviders(
      <Toolbar.Root>
        <RoomReverseDone
          sessionType="recruitment"
          disabled={false}
          onDone={() => {}}
        />
      </Toolbar.Root>,
    );
    expect(
      screen.getByText(
        "Not scored. Your questions are shared with the recruiter.",
      ),
    ).toBeInTheDocument();
  });

  it("only says not scored in practice and sends done on click", () => {
    const onDone = vi.fn();
    renderWithProviders(
      <Toolbar.Root>
        <RoomReverseDone
          sessionType="practice"
          disabled={false}
          onDone={onDone}
        />
      </Toolbar.Root>,
    );
    expect(screen.getByText("Not scored.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "No more questions" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

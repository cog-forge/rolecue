import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { expect, it } from "vitest";
import { CandidateVoices } from "@/features/marketing/components/landing/candidate-voices";

const expanded = () =>
  screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-expanded"));

it("lets the first candidate speak, then the one you pick", () => {
  renderWithIntl(<CandidateVoices />);
  expect(expanded()).toEqual(["true", "false", "false"]);
  fireEvent.click(screen.getByRole("button", { name: /Phạm Khánh Anh/ }));
  expect(expanded()).toEqual(["false", "false", "true"]);
});

it("follows the mouse but not a finger that scrolls past", () => {
  renderWithIntl(<CandidateVoices />);
  const second = screen.getByRole("button", { name: /Lâm Gia Phúc/ });
  fireEvent.pointerEnter(second, { pointerType: "touch" });
  expect(expanded()).toEqual(["true", "false", "false"]);
  fireEvent.pointerEnter(second, { pointerType: "mouse" });
  expect(expanded()).toEqual(["false", "true", "false"]);
});

it("writes the scores the way each language does", () => {
  const { unmount } = renderWithIntl(<CandidateVoices />);
  expect(screen.getByText("92.5")).toBeInTheDocument();
  expect(screen.getByText("84.0")).toBeInTheDocument();
  unmount();
  renderWithIntl(<CandidateVoices />, { locale: "vi" });
  expect(screen.getByText("92,5")).toBeInTheDocument();
});

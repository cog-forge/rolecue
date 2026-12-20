import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CandidateQuestions } from "@/features/recruiter/knowledge/components/candidate-questions";
import { renderWithProviders, USER } from "../question-bank-v2/fixtures";

const mocks = vi.hoisted(() => ({
  getCandidateQuestions: vi.fn(),
}));

vi.mock("@/features/recruiter/knowledge/api/knowledge", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/knowledge/api/knowledge")
  >()),
  ...mocks,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));

beforeEach(() => vi.clearAllMocks());

describe("CandidateQuestions", () => {
  it("renders nothing when the interview had no reverse questions", async () => {
    mocks.getCandidateQuestions.mockResolvedValue([]);
    const { container } = renderWithProviders(
      <CandidateQuestions postingId="p" applicationId="a" />,
    );
    await waitFor(() => expect(mocks.getCandidateQuestions).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("lists the questions as not scored with their sources", async () => {
    mocks.getCandidateQuestions.mockResolvedValue([
      {
        question: "Can I work remotely?",
        reply: "Two days a week.",
        source: "grounded",
        documents: ["Handbook"],
      },
      {
        question: "Did I pass?",
        reply: "Please contact the recruiter.",
        source: "fixed",
        fixed_reason: "redirect",
        documents: [],
      },
    ]);
    renderWithProviders(<CandidateQuestions postingId="p" applicationId="a" />);
    expect(await screen.findByText("Can I work remotely?")).toBeInTheDocument();
    expect(screen.getByText("Not scored")).toBeInTheDocument();
    expect(screen.getByText("Handbook")).toBeInTheDocument();
    expect(screen.getByText("Fixed line")).toBeInTheDocument();
  });
});

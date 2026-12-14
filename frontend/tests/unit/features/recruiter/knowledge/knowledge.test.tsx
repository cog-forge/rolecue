import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentLibrary } from "@/features/recruiter/knowledge/components/document-library";
import { PostingDocuments } from "@/features/recruiter/knowledge/components/posting-documents";
import { AnswerPreview } from "@/features/recruiter/knowledge/components/answer-preview";
import { CandidateQuestions } from "@/features/recruiter/knowledge/components/candidate-questions";
import type { KnowledgeDocument } from "@/features/recruiter/knowledge/schemas/knowledge-schema";
import { renderWithProviders, USER } from "../question-bank-v2/fixtures";

const mocks = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  getPassages: vi.fn(),
  approveDocument: vi.fn(),
  retryDocument: vi.fn(),
  deleteDocument: vi.fn(),
  uploadDocument: vi.fn(),
  getPostingDocuments: vi.fn(),
  setPostingDocuments: vi.fn(),
  previewAnswer: vi.fn(),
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
vi.mock("goey-toast", () => ({
  gooeyToast: { success: vi.fn(), error: vi.fn() },
}));

function document(over: Partial<KnowledgeDocument> = {}): KnowledgeDocument {
  return {
    id: crypto.randomUUID(),
    title: "Backend handbook",
    file_name: "handbook.md",
    mime_type: "text/markdown",
    size_bytes: 1200,
    status: "active",
    passage_count: 12,
    posting_count: 1,
    created_at: "2026-12-13T10:00:00Z",
    updated_at: "2026-12-13T10:00:00Z",
    ...over,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("DocumentLibrary", () => {
  it("shows each status and the scan failure in words", async () => {
    mocks.listDocuments.mockResolvedValue([
      document({ title: "Handbook", status: "active" }),
      document({ title: "FAQ", status: "review" }),
      document({
        title: "Office policy",
        status: "failed",
        failure_reason: "scanned",
        passage_count: 0,
      }),
    ]);
    renderWithProviders(<DocumentLibrary />);
    expect(await screen.findByText("Handbook")).toBeInTheDocument();
    expect(screen.getByText("In use")).toBeInTheDocument();
    expect(screen.getByText("Waiting for review")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Scanned files are not supported yet. Export a PDF with selectable text.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("3 of 50 documents")).toBeInTheDocument();
  });

  it("approves a reviewed document from the review dialog", async () => {
    const review = document({ title: "FAQ", status: "review" });
    mocks.listDocuments.mockResolvedValue([review]);
    mocks.getPassages.mockResolvedValue([
      {
        id: crypto.randomUUID(),
        ordinal: 1,
        section_title: "Interview process",
        content: "Three rounds.",
      },
    ]);
    mocks.approveDocument.mockResolvedValue({ ...review, status: "active" });
    renderWithProviders(<DocumentLibrary />);
    fireEvent.click(await screen.findByRole("button", { name: /Review/ }));
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("Three rounds."),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Use for interviews" }),
    );
    await waitFor(() =>
      expect(mocks.approveDocument).toHaveBeenCalledWith(review.id),
    );
  });

  it("shows the empty state with the upload action", async () => {
    mocks.listDocuments.mockResolvedValue([]);
    renderWithProviders(<DocumentLibrary />);
    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
  });
});

describe("PostingDocuments", () => {
  it("saves only the checked active documents", async () => {
    const a = document({ title: "Handbook" });
    const b = document({ title: "Team culture", posting_count: 0 });
    mocks.listDocuments.mockResolvedValue([
      a,
      b,
      document({ title: "Draft", status: "review" }),
    ]);
    mocks.getPostingDocuments.mockResolvedValue([a]);
    mocks.setPostingDocuments.mockResolvedValue([a, b]);
    renderWithProviders(<PostingDocuments postingId="p-1" />);
    expect(await screen.findByLabelText("Handbook")).toBeChecked();
    expect(screen.queryByLabelText("Draft")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Team culture"));
    fireEvent.click(screen.getByRole("button", { name: "Save documents" }));
    await waitFor(() =>
      expect(mocks.setPostingDocuments).toHaveBeenCalledWith("p-1", [
        a.id,
        b.id,
      ]),
    );
  });
});

describe("AnswerPreview", () => {
  it("shows the fixed line without citations for a redirected question", async () => {
    mocks.previewAnswer.mockResolvedValue({
      text: "I don't have that information. Please contact the recruiter, who can help.",
      source: "fixed",
      fixed_reason: "redirect",
      citations: [],
    });
    renderWithProviders(<AnswerPreview postingId="p-1" />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Did I pass?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(
      await screen.findByText(/Please contact the recruiter/),
    ).toBeInTheDocument();
    expect(screen.getByText("Fixed line")).toBeInTheDocument();
    expect(screen.queryByText("Cited passages")).not.toBeInTheDocument();
    expect(mocks.previewAnswer).toHaveBeenCalledWith("p-1", "Did I pass?");
  });
});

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

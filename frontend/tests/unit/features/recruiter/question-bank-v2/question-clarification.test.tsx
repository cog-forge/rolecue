import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionDetail } from "@/features/recruiter/question-bank-v2/components/question-detail";
import type { WorkItem } from "@/features/recruiter/question-bank-v2/api/types";
import {
  optionSets,
  polyfillSelect,
  renderWithProviders,
  USER,
} from "./fixtures";

// KAN-414: the recruiter approves what the interviewer says when a candidate asks to clarify the question.

const mocks = vi.hoisted(() => ({
  getQuestion: vi.fn(),
  patchQuestion: vi.fn(),
  getOptionSets: vi.fn(),
  getPreferences: vi.fn(),
  listRubrics: vi.fn(),
  listTopics: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<object>()),
  getQuestion: mocks.getQuestion,
  patchQuestion: mocks.patchQuestion,
  getOptionSets: mocks.getOptionSets,
  getPreferences: mocks.getPreferences,
  listQuestionEvents: vi.fn(async () => []),
  listQuestionVersions: vi.fn(async () => []),
  listLinks: vi.fn(async () => []),
}));
vi.mock(
  "@/features/recruiter/reusable-bank/api/reusable-bank",
  async (orig) => ({
    ...(await orig<object>()),
    listReusableBankRubrics: mocks.listRubrics,
    listReusableBankTopics: mocks.listTopics,
  }),
);
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

polyfillSelect();

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    key: "QB-1",
    number: 1,
    status: "draft",
    status_key: null,
    source_type: "manual",
    content: "How would you detect a goroutine leak?",
    expected_answer: null,
    labels: [],
    topic_id: null,
    topic_name: null,
    topic_path: null,
    level_id: null,
    level_name: null,
    difficulty: null,
    question_type: null,
    rubric_id: null,
    rubric_name: null,
    rubric_needs_update: false,
    answer_missing: true,
    ready_for_import: false,
    needs_attention: false,
    answer_time_seconds: null,
    follow_up_probes: [],
    red_flags: [],
    private_notes: null,
    clarification: null,
    custom_fields: {},
    import_count: 0,
    last_imported_at: null,
    postings_using: 0,
    archived_at: null,
    archive_reason: null,
    archive_note: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    ...over,
  };
}

async function renderDetail(it: WorkItem) {
  mocks.getQuestion.mockResolvedValue(it);
  mocks.getOptionSets.mockResolvedValue(optionSets());
  mocks.getPreferences.mockResolvedValue({});
  mocks.listRubrics.mockResolvedValue([]);
  mocks.listTopics.mockResolvedValue([]);
  mocks.patchQuestion.mockImplementation(
    async (_id: string, body: Record<string, unknown>) => ({ ...it, ...body }),
  );
  renderWithProviders(<QuestionDetail questionRef="QB-1" mode="page" />);
  await screen.findByRole("heading", { level: 1, name: it.content });
  return screen.findByRole("textbox", { name: "Clarify for candidates" });
}

beforeEach(() => vi.clearAllMocks());

describe("question detail: Clarify for candidates", () => {
  it("saves the approved explanation", async () => {
    const box = await renderDetail(item());
    fireEvent.change(box, {
      target: { value: "We ask what a goroutine leak is, not how to fix one." },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]);
    await waitFor(() => expect(mocks.patchQuestion).toHaveBeenCalledTimes(1));
    expect(mocks.patchQuestion.mock.calls[0][1]).toMatchObject({
      clarification: "We ask what a goroutine leak is, not how to fix one.",
      expected_updated_at: "2026-12-02T10:00:00Z",
    });
  });

  it("clears it when the text is emptied", async () => {
    const box = await renderDetail(item({ clarification: "Some text." }));
    expect(box).toHaveValue("Some text.");
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]);
    await waitFor(() => expect(mocks.patchQuestion).toHaveBeenCalledTimes(1));
    expect(mocks.patchQuestion.mock.calls[0][1]).toMatchObject({
      clarification: null,
    });
  });

  it("stops at 600 characters and is read-only on an archived question", async () => {
    const box = await renderDetail(
      item({ status: "archived", archived_at: "2026-12-03T00:00:00Z" }),
    );
    expect(box).toHaveAttribute("maxlength", "600");
    expect(box).toBeDisabled();
  });
});

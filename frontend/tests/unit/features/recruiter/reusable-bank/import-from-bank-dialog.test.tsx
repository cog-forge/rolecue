import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportFromBankDialog } from "@/features/recruiter/reusable-bank/components/import-from-bank-dialog";
import type { ReusableQuestion } from "@/features/recruiter/reusable-bank/schemas/reusable-bank-schema";
import {
  optionSets,
  polyfillSelect,
  renderWithProviders,
  USER,
} from "../question-bank-v2/fixtures";

const mocks = vi.hoisted(() => ({
  listQuestions: vi.fn(),
  importFromBank: vi.fn(),
  getFields: vi.fn(),
  searchQuestions: vi.fn(),
  getOptionSets: vi.fn(),
  getPreferences: vi.fn(),
}));

vi.mock(
  "@/features/recruiter/reusable-bank/api/reusable-bank",
  async (orig) => ({
    ...(await orig<
      typeof import("@/features/recruiter/reusable-bank/api/reusable-bank")
    >()),
    listReusableQuestions: mocks.listQuestions,
  }),
);
vi.mock(
  "@/features/recruiter/question-bank/api/question-bank",
  async (orig) => ({
    ...(await orig<
      typeof import("@/features/recruiter/question-bank/api/question-bank")
    >()),
    importFromBank: mocks.importFromBank,
  }),
);
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getFields: mocks.getFields,
  searchQuestions: mocks.searchQuestions,
  getOptionSets: mocks.getOptionSets,
  getPreferences: mocks.getPreferences,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));

polyfillSelect();

const makeQuestion = (index: number): ReusableQuestion => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  source_type: "manual",
  content: `Bank question #${index}`,
  tags: [],
  topic_id: null,
  topic_name: null,
  topic_path: null,
  level_id: null,
  level_name: null,
  difficulty: "medium",
  question_type: "case_study",
  rubric_id: "00000000-0000-4000-8000-000000000999",
  rubric_name: "Default rubric",
  expected_answer: "Expected answer",
  is_active: true,
  rubric_needs_update: false,
  answer_missing: false,
  ready_for_import: true,
  import_count: 0,
  last_imported_at: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOptionSets.mockResolvedValue(optionSets());
  mocks.getFields.mockResolvedValue([]);
  mocks.searchQuestions.mockResolvedValue({
    items: [],
    next_cursor: null,
    total: 0,
    counts: {},
  });
});

describe("ImportFromBankDialog pagination & truncation", () => {
  it("shows honest truncation notice when total exceeds loaded items and loads the next page", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => makeQuestion(i + 1));
    const page2 = [makeQuestion(101), makeQuestion(102)];

    mocks.listQuestions
      .mockResolvedValueOnce({
        items: page1,
        pagination: { limit: 100, offset: 0, total: 102 },
        summary: {
          active_count: 102,
          archived_count: 0,
          needs_attention_count: 0,
          max_capacity: 500,
        },
      })
      .mockResolvedValueOnce({
        items: page2,
        pagination: { limit: 100, offset: 100, total: 102 },
        summary: {
          active_count: 102,
          archived_count: 0,
          needs_attention_count: 0,
          max_capacity: 500,
        },
      });

    renderWithProviders(
      <ImportFromBankDialog
        open
        userId={USER.id}
        postingId="posting-1"
        postingLevelId={null}
        existingQuestions={[]}
        missingMetricIds={[]}
        maxBankSize={200}
        onImported={() => {}}
        onClose={() => {}}
      />,
    );

    expect(
      await screen.findByText(/Showing 100 of 102 ready questions/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() =>
      expect(mocks.listQuestions).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 100, offset: 100 }),
        expect.anything(),
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByText(/Showing 100 of 102 ready questions/i),
      ).not.toBeInTheDocument(),
    );
  });
});

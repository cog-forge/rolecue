import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BulkSaveToBankDialog } from "@/features/recruiter/reusable-bank/components/bulk-save-dialog";
import {
  USER,
  optionSets,
  polyfillSelect,
  renderWithProviders,
} from "../question-bank-v2/fixtures";

const mocks = vi.hoisted(() => ({
  preview: vi.fn(),
  getOptionSets: vi.fn(),
  getPreferences: vi.fn(),
  listTags: vi.fn(),
  listTopics: vi.fn(),
}));

vi.mock(
  "@/features/recruiter/reusable-bank/api/reusable-bank",
  async (orig) => ({
    ...(await orig<
      typeof import("@/features/recruiter/reusable-bank/api/reusable-bank")
    >()),
    previewBulkSave: mocks.preview,
    listReusableBankTags: mocks.listTags,
    listReusableBankTopics: mocks.listTopics,
  }),
);
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getOptionSets: mocks.getOptionSets,
  getPreferences: mocks.getPreferences,
}));

vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));

polyfillSelect();

const ID = "5b1d9a52-6f8b-4a0f-9a64-0f6d6f1a0001";
const result = {
  items: [
    {
      core_question_id: ID,
      content: "How do you find a goroutine leak?",
      rubric_id: null,
      rubric_name: null,
      expected_answer: null,
      level_id: null,
      difficulty: null,
      status: "new",
      tags: [],
    },
  ],
  summary: {
    active_count: 48,
    archived_count: 0,
    needs_attention_count: 0,
    max_capacity: 100,
  },
  topics: [],
};

describe("save to bank dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOptionSets.mockResolvedValue(optionSets());
    mocks.listTags.mockResolvedValue([]);
    mocks.listTopics.mockResolvedValue([]);
  });

  it("lists the questions at once, shows the same-meaning check in the header, and holds Confirm until it is done", async () => {
    let finish: (v: unknown) => void = () => {};
    mocks.preview
      .mockResolvedValueOnce(result)
      .mockImplementationOnce(
        () => new Promise((resolve) => (finish = resolve)),
      );
    renderWithProviders(
      <BulkSaveToBankDialog
        open
        userId="u1"
        postingId="p1"
        coreQuestionIds={[ID]}
        onClose={() => {}}
      />,
    );
    // The quick result is on screen while the AI check is still running.
    expect(await screen.findByText(/goroutine leak/)).toBeInTheDocument();
    await screen.findByText("Checking for similar meaning…");
    const status = screen.getByRole("status");
    const dialog = screen.getByRole("dialog");
    // only one indicator at a time, and it sits in the header next to the title
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(
      within(dialog)
        .getByText("Save Questions to Bank")
        .parentElement?.contains(status),
    ).toBe(true);
    // Saving waits for the check, so a same-meaning duplicate is never saved unseen.
    expect(
      within(dialog).getByRole("button", { name: /confirm save/i }),
    ).toBeDisabled();

    finish(result);
    await waitFor(() =>
      expect(screen.queryByText(/Checking for similar meaning/)).toBeNull(),
    );
    expect(screen.getByText(/goroutine leak/)).toBeInTheDocument();
  });
});

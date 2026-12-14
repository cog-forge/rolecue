import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  classify: vi.fn(),
  confirm: vi.fn(),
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
    classifyBulkSave: mocks.classify,
    confirmBulkSave: mocks.confirm,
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

  it("surfaces semantic preview failure with a retry button", async () => {
    mocks.preview
      .mockResolvedValueOnce(result)
      .mockRejectedValueOnce(new Error("AI timeout"))
      .mockResolvedValueOnce(result);

    renderWithProviders(
      <BulkSaveToBankDialog
        open
        userId="u1"
        postingId="p1"
        coreQuestionIds={[ID]}
        onClose={() => {}}
      />,
    );

    expect(
      await screen.findByText(/Similar-meaning check could not finish/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Retry check/i }));

    await waitFor(() =>
      expect(
        screen.queryByText(/Similar-meaning check could not finish/i),
      ).not.toBeInTheDocument(),
    );
  });

  it("does not overwrite existing posting difficulty during AI classification", async () => {
    const withDifficulty = {
      ...result,
      items: [
        {
          ...result.items[0],
          difficulty: "hard",
          topic_id: null,
          question_type: null,
        },
      ],
    };
    mocks.preview.mockResolvedValue(withDifficulty);
    mocks.classify.mockResolvedValue({
      framework_id: null,
      framework_name: "",
      items: [
        {
          core_question_id: ID,
          topic_id: "00000000-0000-4000-8000-000000000010",
          question_type: "debugging",
          difficulty: "easy",
          tags: ["go"],
          basis: "ai",
          similar_count: 0,
        },
      ],
    });
    mocks.confirm.mockResolvedValue({
      outcomes: [{ core_question_id: ID, status: "saved" }],
      saved_count: 1,
      replaced_count: 0,
      merged_count: 0,
      skipped_count: 0,
      failed_count: 0,
      summary: result.summary,
    });

    renderWithProviders(
      <BulkSaveToBankDialog
        open
        userId="u1"
        postingId="p1"
        coreQuestionIds={[ID]}
        onClose={() => {}}
      />,
    );

    await screen.findByText(/goroutine leak/);
    fireEvent.click(
      screen.getByRole("button", { name: /Categorize with AI/i }),
    );
    await waitFor(() => expect(mocks.classify).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: /Confirm save/i }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1));
    expect(mocks.confirm.mock.calls[0][0].items[0].difficulty).toBe("hard");
  });

  it("offers Save all anyway in the partial-classification prompt and undo for removed rows", async () => {
    const ID2 = "5b1d9a52-6f8b-4a0f-9a64-0f6d6f1a0002";
    const twoItems = {
      ...result,
      items: [
        {
          ...result.items[0],
          topic_id: "00000000-0000-4000-8000-000000000010",
          question_type: "debugging",
          difficulty: "hard",
        },
        {
          ...result.items[0],
          core_question_id: ID2,
          content: "Explain channel buffering in Go.",
          topic_id: null,
          question_type: null,
          difficulty: null,
        },
      ],
    };
    mocks.preview.mockResolvedValue(twoItems);
    mocks.confirm.mockResolvedValue({
      outcomes: [
        { core_question_id: ID, status: "saved" },
        { core_question_id: ID2, status: "saved" },
      ],
      saved_count: 2,
      replaced_count: 0,
      merged_count: 0,
      skipped_count: 0,
      failed_count: 0,
      summary: result.summary,
    });

    renderWithProviders(
      <BulkSaveToBankDialog
        open
        userId="u1"
        postingId="p1"
        coreQuestionIds={[ID, ID2]}
        onClose={() => {}}
      />,
    );

    expect(
      await screen.findByText(/Explain channel buffering in Go/),
    ).toBeInTheDocument();

    // Remove the second row and undo it
    const removeButtons = screen.getAllByRole("button", {
      name: "Remove from save list",
    });
    fireEvent.click(removeButtons[1]);
    expect(
      screen.queryByText(/Explain channel buffering in Go/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/1 question removed from this batch/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Undo$/i }));
    expect(
      await screen.findByText(/Explain channel buffering in Go/),
    ).toBeInTheDocument();

    // Open partial classification prompt and choose "Save all 2 anyway"
    fireEvent.click(screen.getByRole("button", { name: /Save 1 classified/i }));
    const saveAllBtn = await screen.findByRole("button", {
      name: /Save all 2 anyway/i,
    });
    fireEvent.click(saveAllBtn);

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1));
    expect(mocks.confirm.mock.calls[0][0].items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ core_question_id: ID, action: "save_new" }),
        expect.objectContaining({ core_question_id: ID2, action: "save_new" }),
      ]),
    );
  });
});

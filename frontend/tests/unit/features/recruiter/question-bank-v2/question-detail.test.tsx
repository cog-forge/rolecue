import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionDetail } from "@/features/recruiter/question-bank-v2/components/question-detail";
import type { WorkItem } from "@/features/recruiter/question-bank-v2/api/types";
import {
  option,
  optionSets,
  polyfillSelect,
  renderWithProviders,
  USER,
} from "./fixtures";

const mocks = vi.hoisted(() => ({
  getQuestion: vi.fn(),
  patchQuestion: vi.fn(),
  getOptionSets: vi.fn(),
  listCustomFields: vi.fn(),
  getEvents: vi.fn(),
  getVersions: vi.fn(),
  getLinks: vi.fn(),
  getPerformance: vi.fn(),
  getPreferences: vi.fn(),
  listRubrics: vi.fn(),
  listTopics: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getQuestion: mocks.getQuestion,
  patchQuestion: mocks.patchQuestion,
  getOptionSets: mocks.getOptionSets,
  listCustomFields: mocks.listCustomFields,
  getEvents: mocks.getEvents,
  getVersions: mocks.getVersions,
  getLinks: mocks.getLinks,
  getPerformance: mocks.getPerformance,
  getPreferences: mocks.getPreferences,
}));
vi.mock("@/features/rubrics/api/rubrics", async (orig) => ({
  ...(await orig<typeof import("@/features/rubrics/api/rubrics")>()),
  listActiveRubrics: mocks.listRubrics,
}));
vi.mock(
  "@/features/recruiter/reusable-bank/api/reusable-bank",
  async (orig) => ({
    ...(await orig<
      typeof import("@/features/recruiter/reusable-bank/api/reusable-bank")
    >()),
    listReusableBankTopics: mocks.listTopics,
  }),
);
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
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

const withCustom = () =>
  optionSets({
    status: [
      option("status", "draft", "Draft", { color: "#d97706" }),
      option("status", "ready", "Ready", { color: "#16a34a", position: 10 }),
      option("status", "in_review", "In review", {
        system: false,
        color: "#7c3aed",
        position: 20,
      }),
      option("status", "archived", "Archived", {
        color: "#6b7280",
        position: 30,
      }),
    ],
    difficulty: [
      option("difficulty", "easy", "Easy"),
      option("difficulty", "hard", "Hard", { hidden: true, position: 10 }),
      option("difficulty", "expert", "Expert", {
        system: false,
        color: "#7c3aed",
        position: 20,
      }),
    ],
    archive_reason: [
      option("archive_reason", "outdated", "Outdated"),
      option("archive_reason", "policy", "Policy change", {
        system: false,
        position: 10,
      }),
    ],
  });

function load(it: WorkItem, sets = withCustom()) {
  mocks.getQuestion.mockResolvedValue(it);
  mocks.getOptionSets.mockResolvedValue(sets);
  mocks.listCustomFields.mockResolvedValue([]);
  mocks.getEvents.mockResolvedValue([]);
  mocks.getVersions.mockResolvedValue([]);
  mocks.getLinks.mockResolvedValue([]);
  mocks.getPerformance.mockResolvedValue({
    times_asked: 0,
    postings: 0,
    avg_score: null,
    skip_rate: null,
  });
  mocks.getPreferences.mockResolvedValue({});
  mocks.listRubrics.mockResolvedValue([]);
  mocks.listTopics.mockResolvedValue([]);
  mocks.patchQuestion.mockImplementation(
    async (_id: string, body: Record<string, unknown>) => ({ ...it, ...body }),
  );
}

beforeEach(() => vi.clearAllMocks());

async function renderDetail(it: WorkItem, sets = withCustom()) {
  load(it, sets);
  renderWithProviders(<QuestionDetail questionRef="QB-1" mode="page" />);
  await screen.findByRole("heading", { level: 1, name: it.content });
  // the account's lists arrive separately from the question
  await waitFor(() => expect(mocks.getOptionSets).toHaveBeenCalled());
}

describe("question detail: status", () => {
  it("lets the recruiter pick a custom status and saves status_key", async () => {
    await renderDetail(item());
    const combo = await screen.findByRole("combobox", { name: "Status" });
    expect(combo).toHaveTextContent("Automatic (Draft)");
    fireEvent.keyDown(combo, { key: "ArrowDown" });
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "In review" }),
      { key: "Enter" },
    );
    await waitFor(() => expect(mocks.patchQuestion).toHaveBeenCalledTimes(1));
    expect(mocks.patchQuestion.mock.calls[0][1]).toMatchObject({
      status_key: "in_review",
      expected_updated_at: "2026-12-02T10:00:00Z",
    });
  });

  it("goes back to automatic by choosing the first entry", async () => {
    await renderDetail(item({ status: "in_review", status_key: "in_review" }));
    const combo = await screen.findByRole("combobox", { name: "Status" });
    expect(combo).toHaveTextContent("In review");
    fireEvent.keyDown(combo, { key: "ArrowDown" });
    fireEvent.keyDown(
      await screen.findByRole("option", { name: /Automatic/ }),
      { key: "Enter" },
    );
    await waitFor(() => expect(mocks.patchQuestion).toHaveBeenCalled());
    expect(mocks.patchQuestion.mock.calls[0][1]).toMatchObject({
      status_key: null,
    });
  });

  it("says what automatic means for a question that is ready", async () => {
    await renderDetail(item({ ready_for_import: true, status: "ready" }));
    expect(
      await screen.findByRole("combobox", { name: "Status" }),
    ).toHaveTextContent("Automatic (Ready)");
  });

  it("points to the settings when there are no custom statuses", async () => {
    await renderDetail(item(), optionSets());
    const link = await screen.findByRole("link", { name: "Add statuses" });
    expect(link).toHaveAttribute(
      "href",
      "/recruiter/question-bank/settings?tab=status",
    );
    expect(
      screen.queryByRole("combobox", { name: /Automatic/ }),
    ).not.toBeInTheDocument();
  });

  it("shows the configured status name in the header", async () => {
    await renderDetail(item({ status: "in_review", status_key: "in_review" }));
    const header =
      screen.getByRole("banner", { hidden: true }).closest("header") ??
      document.body;
    expect(
      within(header as HTMLElement).getAllByText("In review").length,
    ).toBeGreaterThan(0);
  });

  it("keeps a status that was removed from the list selectable as the current value", async () => {
    // a question can hold a custom status the picker no longer lists; it must not crash
    await renderDetail(item({ status: "retired", status_key: "retired" }));
    expect(await screen.findAllByText("Retired")).not.toHaveLength(0);
  });
});

describe("question detail: difficulty, type and archive reason", () => {
  it("offers the account's own difficulties and keeps a hidden one the question holds", async () => {
    await renderDetail(item({ difficulty: "hard" }));
    const combo = await screen.findByRole("combobox", { name: "Difficulty" });
    expect(combo).toHaveTextContent("Hard");
    fireEvent.keyDown(combo, { key: "ArrowDown" });
    const names = (await screen.findAllByRole("option")).map(
      (o) => o.textContent,
    );
    expect(names).toEqual(["None", "Easy", "Hard", "Expert"]);
  });

  it("does not offer a hidden value to a question that does not hold it", async () => {
    await renderDetail(item({ difficulty: null }));
    fireEvent.keyDown(
      await screen.findByRole("combobox", { name: "Difficulty" }),
      { key: "ArrowDown" },
    );
    const opts = (await screen.findAllByRole("option")).map(
      (o) => o.textContent,
    );
    expect(opts).toEqual(["None", "Easy", "Expert"]);
  });

  it("saves a custom difficulty", async () => {
    await renderDetail(item({ difficulty: "easy" }));
    fireEvent.keyDown(
      await screen.findByRole("combobox", { name: "Difficulty" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(await screen.findByRole("option", { name: "Expert" }), {
      key: "Enter",
    });
    await waitFor(() => expect(mocks.patchQuestion).toHaveBeenCalled());
    expect(mocks.patchQuestion.mock.calls[0][1]).toMatchObject({
      difficulty: "expert",
    });
  });

  it("names a custom archive reason on an archived question", async () => {
    await renderDetail(
      item({
        status: "archived",
        archived_at: "2026-12-03T00:00:00Z",
        archive_reason: "policy",
      }),
    );
    expect(
      await screen.findByText(/Archived as Policy change/),
    ).toBeInTheDocument();
  });

  it("does not let an archived question be edited", async () => {
    await renderDetail(
      item({
        status: "archived",
        archived_at: "2026-12-03T00:00:00Z",
        archive_reason: "outdated",
      }),
    );
    for (const c of await screen.findAllByRole("combobox"))
      expect(c).toBeDisabled();
  });
});

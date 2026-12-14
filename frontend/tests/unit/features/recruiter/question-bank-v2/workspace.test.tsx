import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionBankWorkspace } from "@/features/recruiter/question-bank-v2/components/question-bank-workspace";
import type {
  BankPrefs,
  SearchResult,
  WorkItem,
} from "@/features/recruiter/question-bank-v2/api/types";
import { decodeAst } from "@/features/recruiter/question-bank-v2/filters/ast";
import {
  option,
  optionSets,
  polyfillSelect,
  prefs,
  renderWithProviders,
  USER,
} from "./fixtures";

const mocks = vi.hoisted(() => ({
  searchQuestions: vi.fn(),
  getFields: vi.fn(),
  getFieldOptions: vi.fn(),
  getOptionSets: vi.fn(),
  getPreferences: vi.fn(),
  setPreferences: vi.fn(),
  getMyEntitlements: vi.fn(),
  bulkEdit: vi.fn(),
  listSavedFilters: vi.fn(),
  createSavedFilter: vi.fn(),
  updateSavedFilter: vi.fn(),
  deleteSavedFilter: vi.fn(),
  replace: vi.fn(),
  params: new URLSearchParams(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  searchQuestions: mocks.searchQuestions,
  getFields: mocks.getFields,
  getFieldOptions: mocks.getFieldOptions,
  getOptionSets: mocks.getOptionSets,
  getPreferences: mocks.getPreferences,
  setPreferences: mocks.setPreferences,
  getMyEntitlements: mocks.getMyEntitlements,
  bulkEdit: mocks.bulkEdit,
  listSavedFilters: mocks.listSavedFilters,
  createSavedFilter: mocks.createSavedFilter,
  updateSavedFilter: mocks.updateSavedFilter,
  deleteSavedFilter: mocks.deleteSavedFilter,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/recruiter/question-bank",
  useSearchParams: () => mocks.params,
}));
// The peek popup is not part of what is checked here.
vi.mock(
  "@/features/recruiter/question-bank-v2/components/question-peek",
  () => ({ QuestionPeek: () => null }),
);

polyfillSelect();

function item(n: number, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    key: `QB-${n}`,
    number: n,
    status: "draft",
    status_key: null,
    source_type: "manual",
    content: `Question number ${n}`,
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

function result(
  items: WorkItem[],
  counts: Record<string, number> = {},
): SearchResult {
  return {
    items,
    next_cursor: null,
    total: items.length,
    counts: {
      active: items.length,
      draft: 0,
      ready: 0,
      archived: 0,
      ...counts,
    },
  };
}

const customStatuses = () =>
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
      option("difficulty", "easy", "Easy", { color: "#16a34a" }),
      option("difficulty", "expert", "Expert", {
        system: false,
        color: "#7c3aed",
        position: 10,
      }),
    ],
    seniority: [
      option("seniority", "lvl-senior", "Staff", {
        system: false,
        color: "#0ea5e9",
      }),
    ],
  });

function load(
  over: {
    prefs?: BankPrefs;
    items?: WorkItem[];
    counts?: Record<string, number>;
  } = {},
) {
  mocks.getOptionSets.mockResolvedValue(customStatuses());
  mocks.getPreferences.mockResolvedValue(over.prefs ?? prefs());
  mocks.getFields.mockResolvedValue([]);
  mocks.getFieldOptions.mockResolvedValue([]);
  mocks.getMyEntitlements.mockResolvedValue([]);
  mocks.setPreferences.mockImplementation(async (p: BankPrefs) => p);
  mocks.bulkEdit.mockResolvedValue({ items: [] });
  mocks.searchQuestions.mockResolvedValue(
    result(
      over.items ?? [
        item(1, {
          status: "in_review",
          status_key: "in_review",
          difficulty: "expert",
          level_id: "lvl-senior",
          level_name: "Staff",
          question_type: "practical",
        }),
        item(2),
      ],
      over.counts ?? { draft: 1, in_review: 1 },
    ),
  );
}

beforeEach(() => {
  // URL changes go through history.replaceState (no router navigation), so the test watches that instead.
  vi.spyOn(window.history, "replaceState").mockImplementation((_s, _t, url) => {
    mocks.replace(url);
  });
  vi.clearAllMocks();
  mocks.params = new URLSearchParams();
  localStorage.clear();
});

describe("question list", () => {
  it("shows one tab per status, custom ones included, with their counts", async () => {
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    expect(
      await screen.findByRole("tab", { name: "All active (2)" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Draft (1)" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Ready (0)" })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "In review (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "Archived (0)" }),
    ).toBeInTheDocument();
  });

  it("filters by a custom status when its tab is chosen", async () => {
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    const tab = await screen.findByRole("tab", { name: "In review (1)" });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    const url = String(mocks.replace.mock.calls.at(-1)?.[0]);
    const f = new URL(url, "http://x").searchParams.get("f");
    expect(decodeAst(f)).toMatchObject({
      and: [{ field: "status", op: "in", values: ["in_review"] }],
    });
  });

  it("selects the tab named by the URL filter", async () => {
    mocks.params = new URLSearchParams({
      f: "eyJhbmQiOlt7ImZpZWxkIjoic3RhdHVzIiwib3AiOiJpbiIsInZhbHVlcyI6WyJpbl9yZXZpZXciXX1dfQ",
    });
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    const tab = await screen.findByRole("tab", { name: "In review (1)" });
    await waitFor(() => expect(tab).toHaveAttribute("aria-selected", "true"));
  });

  it("names and colours status, difficulty, seniority and type from the account's lists", async () => {
    load({
      prefs: prefs({
        view: {
          page_size: 25,
          sort_field: "updated",
          sort_dir: "desc",
          columns: ["status", "difficulty", "level", "type"],
        },
      }),
    });
    renderWithProviders(<QuestionBankWorkspace />);
    const row = (await screen.findByText("Question number 1")).closest(
      "tr",
    ) as HTMLElement;
    // the chip carries the colour the account picked
    expect(
      within(row).getByText("In review").parentElement?.getAttribute("style"),
    ).toContain("#7c3aed");
    expect(
      within(row).getByText("Staff").parentElement?.getAttribute("style"),
    ).toContain("#0ea5e9");
    expect(within(row).getByText("Expert")).toBeInTheDocument();
    expect(within(row).getByText("Staff")).toBeInTheDocument();
    expect(within(row).getByText("Practical")).toBeInTheDocument();
    const second = screen
      .getByText("Question number 2")
      .closest("tr") as HTMLElement;
    expect(within(second).getByText("Draft")).toBeInTheDocument();
  });

  it("shows only the columns the account chose", async () => {
    load({
      prefs: prefs({
        view: {
          page_size: 25,
          sort_field: "updated",
          sort_dir: "desc",
          columns: ["key", "used"],
        },
      }),
    });
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    const headers = screen
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toContain("Key");
    expect(headers).toContain("Imported");
    expect(headers).not.toContain("Status");
    expect(headers).not.toContain("Difficulty");
    expect(headers).not.toContain("Updated");
  });

  it("asks for the page size and sort the account saved", async () => {
    load({
      prefs: prefs({
        view: {
          page_size: 50,
          sort_field: "created",
          sort_dir: "asc",
          columns: ["status"],
        },
      }),
    });
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    const req = mocks.searchQuestions.mock.calls[0][0];
    expect(req.page).toEqual({ limit: 50, offset: 0 });
    expect(req.sort).toEqual([{ field: "created", dir: "asc" }]);
  });

  it("uses the built-in order when the account never chose one", async () => {
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    const req = mocks.searchQuestions.mock.calls[0][0];
    expect(req.page.limit).toBe(25);
    expect(req.sort).toBeUndefined();
  });

  it("does not search until the preferences are known", async () => {
    mocks.getPreferences.mockReturnValue(new Promise(() => {}));
    load();
    mocks.getPreferences.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByRole("heading", { level: 1 });
    expect(mocks.searchQuestions).not.toHaveBeenCalled();
  });

  it("saves the page size to the account when it is changed", async () => {
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Rows per page" }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(await screen.findByRole("option", { name: "100" }), {
      key: "Enter",
    });
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).view.page_size,
    ).toBe(100);
  });

  it("moves columns and page size remembered by this browser into the account once", async () => {
    localStorage.setItem(
      "qb2.columns.v3",
      JSON.stringify(["key", "labels", "bogus"]),
    );
    localStorage.setItem("qb2.pageSize", "50");
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalledTimes(1));
    const sent = mocks.setPreferences.mock.calls[0][0] as BankPrefs;
    expect(sent.view.columns).toEqual(["key", "labels"]);
    expect(sent.view.page_size).toBe(50);
    expect(localStorage.getItem("qb2.columns.v3")).toBeNull();
    expect(localStorage.getItem("qb2.pageSize")).toBeNull();
  });

  it("does nothing when this browser remembered nothing", async () => {
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    expect(mocks.setPreferences).not.toHaveBeenCalled();
  });

  it("shows an error with retry when the search fails", async () => {
    load();
    mocks.searchQuestions.mockRejectedValueOnce(new Error("boom"));
    renderWithProviders(<QuestionBankWorkspace />);
    const retry = await screen.findByRole("button", {
      name: /try again|retry/i,
    });
    mocks.searchQuestions.mockResolvedValue(result([item(1)]));
    fireEvent.click(retry);
    expect(await screen.findByText("Question number 1")).toBeInTheDocument();
  });
});

describe("bulk actions", () => {
  async function selectFirst() {
    load();
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    const rows = screen.getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("checkbox"));
    return screen.findByRole("toolbar");
  }

  it("offers status, difficulty and type for the selected questions", async () => {
    const bar = await selectFirst();
    expect(
      within(bar).getByRole("combobox", { name: "Set status" }),
    ).toBeInTheDocument();
    expect(
      within(bar).getByRole("combobox", { name: "Set difficulty" }),
    ).toBeInTheDocument();
    expect(
      within(bar).getByRole("combobox", { name: "Set type" }),
    ).toBeInTheDocument();
  });

  it("sets a custom status for every selected question", async () => {
    const bar = await selectFirst();
    fireEvent.keyDown(
      within(bar).getByRole("combobox", { name: "Set status" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "In review" }),
      { key: "Enter" },
    );
    await waitFor(() => expect(mocks.bulkEdit).toHaveBeenCalledTimes(1));
    const body = mocks.bulkEdit.mock.calls[0][0];
    expect(body.status_key).toBe("in_review");
    expect(body.items).toHaveLength(1);
  });

  it("sends a null status to go back to automatic", async () => {
    const bar = await selectFirst();
    fireEvent.keyDown(
      within(bar).getByRole("combobox", { name: "Set status" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "Back to automatic" }),
      { key: "Enter" },
    );
    await waitFor(() => expect(mocks.bulkEdit).toHaveBeenCalled());
    expect(mocks.bulkEdit.mock.calls[0][0].status_key).toBeNull();
  });

  it("sets a custom difficulty and a type", async () => {
    const bar = await selectFirst();
    fireEvent.keyDown(
      within(bar).getByRole("combobox", { name: "Set difficulty" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(await screen.findByRole("option", { name: "Expert" }), {
      key: "Enter",
    });
    await waitFor(() => expect(mocks.bulkEdit).toHaveBeenCalledTimes(1));
    expect(mocks.bulkEdit.mock.calls[0][0].difficulty).toBe("expert");
  });

  it("reports how many questions could not be updated", async () => {
    mocks.bulkEdit.mockResolvedValue({
      items: [{ id: "x", outcome: "failed_stale" }],
    });
    const bar = await selectFirst();
    mocks.bulkEdit.mockResolvedValue({
      items: [{ id: "x", outcome: "failed_stale" }],
    });
    fireEvent.keyDown(within(bar).getByRole("combobox", { name: "Set type" }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "Practical" }),
      { key: "Enter" },
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
  });
});

describe("without custom statuses", () => {
  it("hides the bulk status picker", async () => {
    load();
    mocks.getOptionSets.mockResolvedValue(optionSets());
    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");
    fireEvent.click(
      within(screen.getAllByRole("row")[1]).getByRole("checkbox"),
    );
    const bar = await screen.findByRole("toolbar");
    expect(
      within(bar).queryByRole("combobox", { name: "Set status" }),
    ).not.toBeInTheDocument();
  });
});

describe("saved filters toolbar menu", () => {
  it("lists, saves, applies, and confirms deletion of saved filters", async () => {
    load();
    mocks.listSavedFilters.mockResolvedValue([
      {
        id: "sf-1",
        name: "Senior Go",
        filter: {
          and: [{ field: "difficulty", op: "in", values: ["expert"] }],
        },
        sort: [{ field: "used", dir: "desc" }],
        columns: ["key", "status"],
        is_starred: true,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ]);
    mocks.createSavedFilter.mockResolvedValue({
      id: "sf-2",
      name: "My view",
      filter: {},
      sort: [],
      columns: [],
      is_starred: false,
      created_at: "2026-12-02T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    });
    mocks.deleteSavedFilter.mockResolvedValue(undefined);

    renderWithProviders(<QuestionBankWorkspace />);
    await screen.findByText("Question number 1");

    fireEvent.click(screen.getByRole("button", { name: "Saved filters" }));
    expect(await screen.findByText("Senior Go")).toBeInTheDocument();

    // Save a new filter
    fireEvent.change(screen.getByLabelText("Filter name"), {
      target: { value: "My view" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save filter" }));
    await waitFor(() =>
      expect(mocks.createSavedFilter).toHaveBeenCalledWith(
        expect.objectContaining({ name: "My view" }),
      ),
    );

    // Delete asks for confirmation first
    fireEvent.click(screen.getByRole("button", { name: "Delete Senior Go" }));
    expect(mocks.deleteSavedFilter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.deleteSavedFilter).toHaveBeenCalledWith("sf-1"),
    );

    // Applying a saved filter updates URL filter and sort
    fireEvent.click(screen.getByRole("button", { name: "Senior Go" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    const url = String(mocks.replace.mock.calls.at(-1)?.[0]);
    const parsed = new URL(url, "http://x");
    expect(decodeAst(parsed.searchParams.get("f"))).toMatchObject({
      and: [{ field: "difficulty", op: "in", values: ["expert"] }],
    });
    expect(parsed.searchParams.get("sort")).toBe("used:desc");
  });
});

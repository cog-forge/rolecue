import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FilterFieldsPrefs,
  ListViewPrefs,
  NewQuestionPrefs,
} from "@/features/recruiter/question-bank-v2/components/bank-preferences";
import type {
  BankPrefs,
  FieldDescriptor,
} from "@/features/recruiter/question-bank-v2/api/types";
import {
  optionSets,
  polyfillSelect,
  prefs,
  renderWithProviders,
  USER,
} from "./fixtures";

const mocks = vi.hoisted(() => ({
  getPreferences: vi.fn(),
  setPreferences: vi.fn(),
  getFields: vi.fn(),
  setPinnedFields: vi.fn(),
  getOptionSets: vi.fn(),
  listLabels: vi.fn(),
  listTopics: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getPreferences: mocks.getPreferences,
  setPreferences: mocks.setPreferences,
  getFields: mocks.getFields,
  setPinnedFields: mocks.setPinnedFields,
  getOptionSets: mocks.getOptionSets,
  listLabels: mocks.listLabels,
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

polyfillSelect();

function field(
  key: string,
  name: string,
  over: Partial<FieldDescriptor> = {},
): FieldDescriptor {
  return {
    key,
    name,
    type: "enum",
    operators: ["in"],
    source: "builtin",
    pinned: false,
    hidden: false,
    sortable: false,
    ...over,
  };
}

function load(p: BankPrefs = prefs()) {
  mocks.getPreferences.mockResolvedValue(p);
  mocks.getOptionSets.mockResolvedValue(optionSets());
  mocks.listLabels.mockResolvedValue([]);
  mocks.listTopics.mockResolvedValue([]);
  mocks.setPreferences.mockImplementation(async (next: BankPrefs) => next);
  mocks.setPinnedFields.mockResolvedValue(undefined);
}

beforeEach(() => vi.clearAllMocks());

describe("NewQuestionPrefs", () => {
  it("starts clean: nothing to save", async () => {
    load();
    renderWithProviders(<NewQuestionPrefs />);
    expect(
      await screen.findByText("All changes are saved"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
  });

  it("saves required fields without touching the other settings", async () => {
    load(
      prefs({
        view: {
          page_size: 50,
          sort_field: "created",
          sort_dir: "asc",
          columns: ["key"],
        },
      }),
    );
    renderWithProviders(<NewQuestionPrefs />);
    const difficulty = await screen.findByRole("switch", {
      name: "Difficulty",
    });
    fireEvent.click(difficulty);
    expect(
      await screen.findByText("You have unsaved changes"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalledTimes(1));
    const sent = mocks.setPreferences.mock.calls[0][0] as BankPrefs;
    expect(sent.required).toEqual(["difficulty"]);
    expect(sent.view).toEqual({
      page_size: 50,
      sort_field: "created",
      sort_dir: "asc",
      columns: ["key"],
    });
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  });

  it("turns a required field off again", async () => {
    load(prefs({ required: ["topic", "labels"] }));
    renderWithProviders(<NewQuestionPrefs />);
    const topic = await screen.findByRole("switch", { name: "Topic" });
    expect(topic).toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Difficulty" }),
    ).not.toBeChecked();
    fireEvent.click(topic);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).required,
    ).toEqual(["labels"]);
  });

  it("refuses an answer time outside 30 to 600 seconds", async () => {
    load();
    renderWithProviders(<NewQuestionPrefs />);
    const input = await screen.findByLabelText("Answer time (seconds)");
    fireEvent.change(input, { target: { value: "5" } });
    expect(
      screen.getByText("Answer time must be between 30 and 600 seconds."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(mocks.setPreferences).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "900" } });
    expect(
      screen.getByText("Answer time must be between 30 and 600 seconds."),
    ).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "120" } });
    expect(
      screen.queryByText("Answer time must be between 30 and 600 seconds."),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).defaults
        .answer_time_seconds,
    ).toBe(120);
  });

  it("clears the answer time when the box is emptied", async () => {
    const base = prefs();
    load({ ...base, defaults: { ...base.defaults, answer_time_seconds: 90 } });
    renderWithProviders(<NewQuestionPrefs />);
    const input = await screen.findByLabelText("Answer time (seconds)");
    expect(input).toHaveValue(90);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).defaults
        .answer_time_seconds,
    ).toBeNull();
  });

  it("saves a default difficulty chosen from the account's own list", async () => {
    load();
    renderWithProviders(<NewQuestionPrefs />);
    const trigger = await screen.findByRole("combobox", { name: "Difficulty" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "Hard" }), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).defaults.difficulty,
    ).toBe("hard");
  });

  it("discards unsaved changes", async () => {
    load();
    renderWithProviders(<NewQuestionPrefs />);
    const sw = await screen.findByRole("switch", { name: "Level" });
    fireEvent.click(sw);
    expect(sw).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(sw).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("shows an error and keeps the changes when saving fails", async () => {
    load();
    mocks.setPreferences.mockRejectedValue(new Error("boom"));
    renderWithProviders(<NewQuestionPrefs />);
    fireEvent.click(await screen.findByRole("switch", { name: "Labels" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(screen.getByRole("switch", { name: "Labels" })).toBeChecked();
    expect(screen.getByText("You have unsaved changes")).toBeInTheDocument();
  });
});

describe("ListViewPrefs", () => {
  it("saves page size, sort and direction", async () => {
    load();
    renderWithProviders(<ListViewPrefs />);
    fireEvent.keyDown(
      await screen.findByRole("combobox", { name: "Questions per page" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(await screen.findByRole("option", { name: "50" }), {
      key: "Enter",
    });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort by" }), {
      key: "ArrowDown",
    });
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "Times imported" }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    const sent = mocks.setPreferences.mock.calls[0][0] as BankPrefs;
    expect(sent.view).toMatchObject({
      page_size: 50,
      sort_field: "used",
      sort_dir: "asc",
    });
    expect(sent.required).toEqual([]);
  });

  it("keeps the columns in list order and always shows the question column", async () => {
    load(
      prefs({
        view: {
          page_size: 25,
          sort_field: "updated",
          sort_dir: "desc",
          columns: ["difficulty", "updated"],
        },
      }),
    );
    renderWithProviders(<ListViewPrefs />);
    const key = await screen.findByRole("checkbox", { name: "Key" });
    expect(screen.getByRole("checkbox", { name: "Question" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Difficulty" })).toBeChecked();
    expect(key).not.toBeChecked();
    fireEvent.click(key);
    fireEvent.click(screen.getByRole("checkbox", { name: "Updated" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).view.columns,
    ).toEqual(["key", "difficulty"]);
  });

  it("resets the columns to the defaults", async () => {
    load(
      prefs({
        view: {
          page_size: 25,
          sort_field: "updated",
          sort_dir: "desc",
          columns: ["key", "labels", "level", "used"],
        },
      }),
    );
    renderWithProviders(<ListViewPrefs />);
    await screen.findByRole("checkbox", { name: "Key" });
    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).view.columns,
    ).toEqual(["difficulty", "updated"]);
  });

  it("allows an empty set of optional columns", async () => {
    load(
      prefs({
        view: {
          page_size: 25,
          sort_field: "updated",
          sort_dir: "desc",
          columns: ["difficulty"],
        },
      }),
    );
    renderWithProviders(<ListViewPrefs />);
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "Difficulty" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).view.columns,
    ).toEqual([]);
  });
});

describe("FilterFieldsPrefs", () => {
  const fields = [
    field("status", "Status", { pinned: true }),
    field("labels", "Labels", { pinned: true }),
    field("difficulty", "Difficulty"),
    field("source", "Source", { hidden: true }),
    field("cf.team", "Team", { source: "custom", type: "select" }),
  ];

  it("lists every field with its availability and default visibility", async () => {
    load();
    mocks.getFields.mockResolvedValue(fields);
    renderWithProviders(<FilterFieldsPrefs />);
    expect(await screen.findByText("Status")).toBeInTheDocument();
    expect(screen.getByText("Team")).toBeInTheDocument();
    expect(screen.getByText("Custom")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Offer Status in filters" }),
    ).toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Offer Source in filters" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Show Status when the filter opens" }),
    ).toBeChecked();
    expect(
      screen.getByRole("switch", {
        name: "Show Difficulty when the filter opens",
      }),
    ).not.toBeChecked();
    // a field that is not offered cannot be shown by default
    expect(
      screen.getByRole("switch", { name: "Show Source when the filter opens" }),
    ).toBeDisabled();
  });

  it("turning a field off also takes it off the default list, and saves both settings", async () => {
    load(prefs());
    mocks.getFields.mockResolvedValue(fields);
    renderWithProviders(<FilterFieldsPrefs />);
    fireEvent.click(
      await screen.findByRole("switch", { name: "Offer Labels in filters" }),
    );
    expect(
      screen.getByRole("switch", { name: "Show Labels when the filter opens" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Show Labels when the filter opens" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("switch", {
        name: "Show Difficulty when the filter opens",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalledTimes(1));
    const sent = mocks.setPreferences.mock.calls[0][0] as BankPrefs;
    expect(sent.filter_fields.hidden.sort()).toEqual(["labels", "source"]);
    expect(sent.filter_fields.order).toEqual([
      "status",
      "labels",
      "difficulty",
      "source",
      "cf.team",
    ]);
    await waitFor(() => expect(mocks.setPinnedFields).toHaveBeenCalledTimes(1));
    expect(mocks.setPinnedFields.mock.calls[0][0]).toEqual([
      "status",
      "difficulty",
    ]);
  });

  it("restores a field's default visibility when turned back on", async () => {
    load(prefs());
    mocks.getFields.mockResolvedValue(fields);
    renderWithProviders(<FilterFieldsPrefs />);
    const offer = await screen.findByRole("switch", {
      name: "Offer Source in filters",
    });
    fireEvent.click(offer);
    expect(offer).toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Show Source when the filter opens" }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.setPreferences).toHaveBeenCalled());
    expect(
      (mocks.setPreferences.mock.calls[0][0] as BankPrefs).filter_fields.hidden,
    ).toEqual([]);
  });

  it("discards changes", async () => {
    load();
    mocks.getFields.mockResolvedValue(fields);
    renderWithProviders(<FilterFieldsPrefs />);
    const offer = await screen.findByRole("switch", {
      name: "Offer Difficulty in filters",
    });
    fireEvent.click(offer);
    expect(offer).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(offer).toBeChecked();
  });

  it("shows an error with retry when the fields cannot load", async () => {
    load();
    mocks.getFields.mockRejectedValueOnce(new Error("boom"));
    renderWithProviders(<FilterFieldsPrefs />);
    const retry = await screen.findByRole("button", {
      name: /try again|retry/i,
    });
    mocks.getFields.mockResolvedValue(fields);
    fireEvent.click(retry);
    expect(await screen.findByText("Status")).toBeInTheDocument();
  });

  it("reports a failed save and keeps the edits", async () => {
    load();
    mocks.getFields.mockResolvedValue(fields);
    mocks.setPreferences.mockRejectedValue(new Error("boom"));
    renderWithProviders(<FilterFieldsPrefs />);
    fireEvent.click(
      await screen.findByRole("switch", {
        name: "Offer Difficulty in filters",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(mocks.setPinnedFields).not.toHaveBeenCalled();
    expect(
      screen.getByRole("switch", { name: "Offer Difficulty in filters" }),
    ).not.toBeChecked();
  });

  it("renders in Vietnamese", async () => {
    load();
    mocks.getFields.mockResolvedValue(fields);
    renderWithProviders(<FilterFieldsPrefs />, { locale: "vi" });
    expect(
      await screen.findByRole("heading", { name: "Trường bộ lọc" }),
    ).toBeInTheDocument();
    expect(
      within(await screen.findByRole("list")).getAllByRole("listitem"),
    ).toHaveLength(fields.length);
  });
});

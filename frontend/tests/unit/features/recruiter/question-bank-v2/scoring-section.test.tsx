import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseScoringLevels,
  ScoringSection,
} from "@/features/recruiter/question-bank-v2/components/scoring-section";
import type { WorkItem } from "@/features/recruiter/question-bank-v2/api/types";
import type { Rubric } from "@/features/rubrics/schemas/rubric-schema";
import { renderWithProviders, USER } from "./fixtures";

const mocks = vi.hoisted(() => ({
  getRubric: vi.fn(),
  getRubricMetrics: vi.fn(),
  writeRubric: vi.fn(),
  searchQuestions: vi.fn(),
  formProps: vi.fn(),
}));

vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("@/features/rubrics/api/rubrics", async (orig) => ({
  ...(await orig<typeof import("@/features/rubrics/api/rubrics")>()),
  getRubric: mocks.getRubric,
  getRubricMetrics: mocks.getRubricMetrics,
  writeRubric: mocks.writeRubric,
}));
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  searchQuestions: mocks.searchQuestions,
}));
// The full form is covered by its own tests; here it is a stub that submits fixed values.
vi.mock("@/features/rubrics/components/rubric-form", () => ({
  RubricForm: (p: {
    rubric: Rubric | null;
    defaultQuestionType?: string;
    error: string | null;
    conflict: boolean;
    onSave: (v: unknown, updatedAt?: string) => void;
    onClose: () => void;
  }) => {
    mocks.formProps(p);
    return (
      <div>
        <p>form:{p.rubric ? p.rubric.name : "blank"}</p>
        {p.error && <p role="alert">{p.error}</p>}
        <button
          onClick={() =>
            p.onSave(
              {
                name: "Saved",
                description: "",
                question_type: "debugging",
                criteria: (p.rubric?.criteria ?? []).map((c) => ({ ...c })),
              },
              p.rubric?.updated_at,
            )
          }
        >
          save-form
        </button>
        <button onClick={p.onClose}>close-form</button>
      </div>
    );
  },
}));

const guide = (over: Partial<Rubric> = {}): Rubric => ({
  id: "g1",
  name: "Debugging guide",
  description: "How to grade a debugging answer",
  question_type: "debugging",
  scope: "recruiter",
  is_active: true,
  updated_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
  criteria_count: 2,
  max_points: 8,
  is_own: true,
  can_manage: true,
  locked: false,
  reference_count: 0,
  criteria: [
    {
      id: "c1",
      metric_id: "m1",
      metric_name: "Technical Accuracy",
      name: "Finds the root cause",
      max_points: 5,
      scoring_guide: "0 none, 5 full",
    },
    {
      id: "c2",
      metric_id: "m2",
      name: "Explains the fix",
      max_points: 3,
      scoring_guide: "0 none, 3 full",
    },
  ],
  ...over,
});

const item = (over: Partial<WorkItem> = {}) =>
  ({
    id: "q1",
    rubric_id: "g1",
    rubric_needs_update: false,
    expected_answer: "Use pprof",
    question_type: "debugging",
    ...over,
  }) as WorkItem;

function setup(
  it: WorkItem,
  g: Rubric | null = guide(),
  opts: { disabled?: boolean; total?: number } = {},
) {
  mocks.getRubric.mockResolvedValue(g);
  mocks.getRubricMetrics.mockResolvedValue([
    { id: "m1", name: "Technical Accuracy" },
  ]);
  mocks.searchQuestions.mockResolvedValue({
    items: [],
    total: opts.total ?? 1,
    next_cursor: null,
    counts: {},
  });
  const onAssign = vi.fn();
  renderWithProviders(
    <ScoringSection
      item={it}
      disabled={opts.disabled ?? false}
      onAssign={onAssign}
    />,
  );
  return { onAssign };
}

beforeEach(() => vi.clearAllMocks());

describe("parseScoringLevels", () => {
  it("splits standard N = ...; scoring guides into structured rows", () => {
    expect(
      parseScoringLevels(
        "0 = No choice made; 1 = A choice with no reasons; 2 = Generic reasons",
      ),
    ).toEqual([
      { score: "0", text: "No choice made" },
      { score: "1", text: "A choice with no reasons" },
      { score: "2", text: "Generic reasons" },
    ]);
  });

  it("preserves semicolons inside a level description", () => {
    expect(
      parseScoringLevels(
        "0 = Missing; fails to explain; 1 = Partial; covers one case; 2 = Complete;",
      ),
    ).toEqual([
      { score: "0", text: "Missing; fails to explain" },
      { score: "1", text: "Partial; covers one case" },
      { score: "2", text: "Complete" },
    ]);
  });

  it("returns null for free-form or partially formatted guides so no text is lost", () => {
    expect(parseScoringLevels("0 none, 5 full")).toBeNull();
    expect(parseScoringLevels("Intro text; 1 = Partial; 2 = Full")).toBeNull();
    expect(parseScoringLevels("   ")).toBeNull();
  });
});

describe("ScoringSection", () => {
  it("omits the guide header block, starts criteria collapsed, and opens one criterion at a time", async () => {
    setup(
      item(),
      guide({
        criteria: [
          {
            id: "c1",
            metric_id: "m1",
            metric_name: "Technical Accuracy",
            name: "Finds the root cause",
            max_points: 5,
            scoring_guide:
              "0 = Missed cause; 3 = Partial cause; 5 = Exact root cause",
          },
          {
            id: "c2",
            metric_id: "m2",
            name: "Explains the fix",
            max_points: 3,
            scoring_guide: "0 none, 3 full",
          },
        ],
      }),
    );
    const first = await screen.findByRole("button", {
      name: /Finds the root cause/,
    });
    const second = screen.getByRole("button", { name: /Explains the fix/ });
    // Guide header block (name, Built-in/Yours, total points, description) is omitted.
    expect(screen.queryByText("Debugging guide")).toBeNull();
    expect(screen.queryByText("8 points")).toBeNull();
    expect(screen.queryByText("How to grade a debugging answer")).toBeNull();
    expect(screen.getByText("5 pts")).toBeInTheDocument();
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "false");

    // Opening the first reveals metric_name and structured score levels.
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Technical Accuracy")).toBeVisible();
    expect(screen.getByText("Exact root cause")).toBeVisible();

    // Opening the second collapses the first and shows free-form text verbatim.
    fireEvent.click(second);
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("0 none, 3 full")).toBeVisible();
  });

  it("checklists the reference answer and the guide", async () => {
    setup(item({ rubric_id: null, expected_answer: null }), null);
    const list = (await screen.findByText("Reference answer")).closest("ul")!;
    expect(list.textContent).toContain("Scoring guide");
    expect(screen.getByText(/No scoring guide yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /remove/i })).toBeNull();
    expect(mocks.getRubric).not.toHaveBeenCalled();
  });

  it("an own, unlocked guide can be edited in place", async () => {
    setup(item());
    fireEvent.click(await screen.findByRole("button", { name: "Edit guide" }));
    expect(await screen.findByText("form:Debugging guide")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Customise a copy" }),
    ).toBeNull();
  });

  it("a locked guide offers a copy, never Edit, and explains why", async () => {
    setup(item(), guide({ locked: true, reference_count: 2 }));
    expect(
      await screen.findByText("Used by 2 posting questions"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit guide" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Customise a copy" }),
    ).toHaveAttribute("title", expect.stringMatching(/posting questions/));
  });

  it("a built-in guide offers a copy, never Edit", async () => {
    setup(item(), guide({ scope: "system", is_own: false, can_manage: false }));
    await screen.findByRole("button", { name: "Customise a copy" });
    expect(screen.queryByText("Built-in")).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit guide" })).toBeNull();
  });

  it("warns when other bank questions share a guide that is about to change", async () => {
    setup(item(), guide(), { total: 4 });
    expect(
      await screen.findByText(/3 other bank questions use this guide/),
    ).toBeInTheDocument();
  });

  it("does not warn when this is the only question using it", async () => {
    setup(item(), guide(), { total: 1 });
    await screen.findByText("Finds the root cause");
    expect(screen.queryByText(/other bank question/)).toBeNull();
  });

  it("saving a new guide attaches it to this question and presets its type", async () => {
    mocks.writeRubric.mockResolvedValue(guide({ id: "new1" }));
    const { onAssign } = setup(item({ rubric_id: null }), null);
    fireEvent.click(await screen.findByRole("button", { name: "New guide" }));
    expect(await screen.findByText("form:blank")).toBeInTheDocument();
    expect(mocks.formProps.mock.calls.at(-1)![0].defaultQuestionType).toBe(
      "debugging",
    );
    fireEvent.click(screen.getByText("save-form"));
    await waitFor(() => expect(onAssign).toHaveBeenCalledWith("new1"));
    expect(mocks.writeRubric).toHaveBeenCalledWith({
      body: expect.objectContaining({ name: "Saved" }),
    });
    expect(mocks.writeRubric.mock.calls[0][0].id).toBeUndefined();
  });

  it("a copy is created only on save, without criterion ids, and replaces the guide on the question", async () => {
    mocks.writeRubric.mockResolvedValue(guide({ id: "copy1" }));
    const { onAssign } = setup(
      item(),
      guide({ locked: true, reference_count: 1 }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Customise a copy" }),
    );
    expect(
      await screen.findByText("form:Debugging guide (copy)"),
    ).toBeInTheDocument();
    expect(mocks.writeRubric).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("save-form"));
    await waitFor(() => expect(onAssign).toHaveBeenCalledWith("copy1"));
    const body = mocks.writeRubric.mock.calls[0][0].body;
    expect(mocks.writeRubric.mock.calls[0][0].id).toBeUndefined();
    expect(
      body.criteria.every((c: { id?: string }) => c.id === undefined),
    ).toBe(true);
    expect(body.criteria).toHaveLength(2);
  });

  it("cancelling a copy saves nothing and changes nothing", async () => {
    const { onAssign } = setup(item(), guide({ locked: true }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Customise a copy" }),
    );
    fireEvent.click(await screen.findByText("close-form"));
    await waitFor(() => expect(screen.queryByText(/^form:/)).toBeNull());
    expect(mocks.writeRubric).not.toHaveBeenCalled();
    expect(onAssign).not.toHaveBeenCalled();
  });

  it("editing keeps the same guide, sends the revision token and does not reassign", async () => {
    mocks.writeRubric.mockResolvedValue(guide());
    const { onAssign } = setup(item());
    fireEvent.click(await screen.findByRole("button", { name: "Edit guide" }));
    fireEvent.click(await screen.findByText("save-form"));
    await waitFor(() => expect(mocks.writeRubric).toHaveBeenCalled());
    expect(mocks.writeRubric.mock.calls[0][0]).toMatchObject({
      id: "g1",
      body: { updated_at: "2026-01-01T00:00:00Z" },
    });
    await waitFor(() => expect(screen.queryByText(/^form:/)).toBeNull());
    expect(onAssign).not.toHaveBeenCalled();
  });

  it("keeps the editor open and shows the error when saving fails", async () => {
    mocks.writeRubric.mockRejectedValue(new Error("nope"));
    const { onAssign } = setup(item());
    fireEvent.click(await screen.findByRole("button", { name: "Edit guide" }));
    fireEvent.click(await screen.findByText("save-form"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onAssign).not.toHaveBeenCalled();
  });

  it("Remove detaches the guide", async () => {
    const { onAssign } = setup(item());
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(onAssign).toHaveBeenCalledWith(null);
  });

  it("an archived question can be read but not changed", async () => {
    setup(item(), guide(), { disabled: true });
    await screen.findByText("Finds the root cause");
    for (const name of [
      "Edit guide",
      "New guide",
      "Remove",
      "Customise a copy",
    ])
      expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("a guide that is no longer usable is treated as no guide", async () => {
    setup(item({ rubric_needs_update: true }), null);
    expect(await screen.findByText(/No scoring guide yet/)).toBeInTheDocument();
    expect(mocks.getRubric).not.toHaveBeenCalled();
  });

  it("shows a message when the guide cannot be loaded", async () => {
    mocks.getRubric.mockRejectedValue(new Error("x"));
    mocks.searchQuestions.mockResolvedValue({
      items: [],
      total: 0,
      next_cursor: null,
      counts: {},
    });
    renderWithProviders(
      <ScoringSection item={item()} disabled={false} onAssign={vi.fn()} />,
    );
    expect(
      await screen.findByText("Could not load this scoring guide."),
    ).toBeInTheDocument();
    expect(within(document.body).queryByText("Edit guide")).toBeNull();
  });
});

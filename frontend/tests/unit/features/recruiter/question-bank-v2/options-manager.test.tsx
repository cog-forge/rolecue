import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OptionsManager } from "@/features/recruiter/question-bank-v2/components/options-manager";
import type { OptionSets } from "@/features/recruiter/question-bank-v2/api/types";
import {
  option,
  optionSets,
  polyfillSelect,
  renderWithProviders,
  USER,
} from "./fixtures";

const mocks = vi.hoisted(() => ({
  getOptionSets: vi.fn(),
  createOption: vi.fn(),
  updateOption: vi.fn(),
  resetOption: vi.fn(),
  reorderOptions: vi.fn(),
  deleteOption: vi.fn(),
  getMyEntitlements: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getOptionSets: mocks.getOptionSets,
  createOption: mocks.createOption,
  updateOption: mocks.updateOption,
  resetOption: mocks.resetOption,
  reorderOptions: mocks.reorderOptions,
  deleteOption: mocks.deleteOption,
  getMyEntitlements: mocks.getMyEntitlements,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));

polyfillSelect();

function load(sets: OptionSets, limit = 10) {
  mocks.getOptionSets.mockResolvedValue(sets);
  mocks.getMyEntitlements.mockResolvedValue([
    {
      key: "qbank.max_custom_options",
      value: limit,
      source: "plan",
      description: "",
      usage: 0,
    },
  ]);
}

const withCustom = () =>
  optionSets({
    difficulty: [
      option("difficulty", "easy", "Easy", { usage: 4 }),
      option("difficulty", "hard", "Hard", {
        position: 10,
        customized: true,
        default_name: "Hard",
        name: "Brutal",
      }),
      option("difficulty", "expert", "Expert", {
        system: false,
        position: 20,
        usage: 3,
        description: "Staff level",
      }),
      option("difficulty", "trivia", "Trivia", {
        system: false,
        position: 30,
        usage: 0,
      }),
    ],
  });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("OptionsManager list", () => {
  it("shows built-in and custom values with their usage and badges", async () => {
    load(withCustom());
    renderWithProviders(<OptionsManager kind="difficulty" />);
    expect(
      await screen.findByRole("heading", { name: "Difficulty levels" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Easy")).toBeInTheDocument();
    expect(screen.getByText("Brutal")).toBeInTheDocument();
    expect(screen.getByText("Expert")).toBeInTheDocument();
    expect(screen.getByText("Staff level")).toBeInTheDocument();
    expect(screen.getByText("4 questions")).toBeInTheDocument();
    expect(screen.getByText("3 questions")).toBeInTheDocument();
    expect(screen.getAllByText("Built-in")).toHaveLength(2);
    expect(screen.getAllByText("Custom")).toHaveLength(2);
    // a renamed built-in tells its original name
    expect(screen.getByText("Built-in name: Hard")).toBeInTheDocument();
  });

  it("offers Delete only on custom values and Reset only on customised built-ins", async () => {
    load(withCustom());
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    expect(
      screen.queryByRole("button", { name: "Delete Easy" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete Brutal" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete Expert" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete Trivia" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Reset Brutal/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Reset Easy/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Reset Expert/ }),
    ).not.toBeInTheDocument();
  });

  it("never offers to hide a status", async () => {
    load(optionSets());
    renderWithProviders(<OptionsManager kind="status" />);
    await screen.findByText("Draft");
    expect(
      screen.queryByRole("button", { name: /^Hide / }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(3);
  });

  it("offers Hide on other lists and Show on a hidden value", async () => {
    load(
      optionSets({
        difficulty: [
          option("difficulty", "easy", "Easy"),
          option("difficulty", "hard", "Hard", {
            hidden: true,
            customized: true,
            position: 10,
          }),
        ],
      }),
    );
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Easy");
    expect(
      screen.getByRole("button", { name: "Hide Easy" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show Hard" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Hidden")).toBeInTheDocument();
  });

  it("shows a loading skeleton, then an error with retry", async () => {
    mocks.getOptionSets.mockRejectedValueOnce(new Error("boom"));
    mocks.getMyEntitlements.mockResolvedValue([]);
    renderWithProviders(<OptionsManager kind="difficulty" />);
    expect(document.querySelector("[aria-busy]")).toBeInTheDocument();
    const retry = await screen.findByRole("button", {
      name: /try again|retry/i,
    });
    mocks.getOptionSets.mockResolvedValue(withCustom());
    fireEvent.click(retry);
    expect(await screen.findByText("Expert")).toBeInTheDocument();
    expect(mocks.getOptionSets).toHaveBeenCalledTimes(2);
  });

  it("renders in Vietnamese", async () => {
    load(optionSets());
    renderWithProviders(<OptionsManager kind="difficulty" />, { locale: "vi" });
    expect(
      await screen.findByRole("heading", { name: "Mức độ khó" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Thêm giá trị/ }),
    ).toBeInTheDocument();
    // built-in values follow the interface language
    expect(await screen.findByText("Dễ")).toBeInTheDocument();
    expect(screen.getByText("Khó")).toBeInTheDocument();
  });

  it("shows the plan limit and disables Add when it is reached", async () => {
    load(withCustom(), 2);
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    expect(await screen.findByText("2 of 2 custom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add value/ })).toBeDisabled();
  });

  it("keeps Add enabled below the limit", async () => {
    load(withCustom(), 5);
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    expect(await screen.findByText("2 of 5 custom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add value/ })).toBeEnabled();
  });
});

describe("adding a value", () => {
  async function openAdd() {
    load(withCustom());
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    fireEvent.click(screen.getByRole("button", { name: /Add value/ }));
    return screen.findByRole("dialog");
  }

  it("cannot be saved empty", async () => {
    const dialog = await openAdd();
    expect(
      within(dialog).getByRole("button", { name: "Add value" }),
    ).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "   " },
    });
    expect(
      within(dialog).getByRole("button", { name: "Add value" }),
    ).toBeDisabled();
  });

  it("refuses a name that another value already has, in any case", async () => {
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "easy" },
    });
    expect(
      within(dialog).getByText("Another value already has this name."),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Add value" }),
    ).toBeDisabled();
    // the name a built-in shows after a rename counts too
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: " BRUTAL " },
    });
    expect(
      within(dialog).getByText("Another value already has this name."),
    ).toBeInTheDocument();
  });

  it("refuses a name longer than 40 characters", async () => {
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "x".repeat(41) },
    });
    expect(
      within(dialog).getByRole("button", { name: "Add value" }),
    ).toBeDisabled();
  });

  it("creates the value with a trimmed name and a hex colour, then closes", async () => {
    mocks.createOption.mockResolvedValue(
      option("difficulty", "insane", "Insane", { system: false }),
    );
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "  Insane   level " },
    });
    fireEvent.change(within(dialog).getByLabelText("Description"), {
      target: { value: "  For staff roles " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add value" }));
    await waitFor(() => expect(mocks.createOption).toHaveBeenCalledTimes(1));
    const [kind, body] = mocks.createOption.mock.calls[0];
    expect(kind).toBe("difficulty");
    expect(body.name).toBe("Insane level");
    expect(body.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(body.description).toBe("For staff roles");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.success).toHaveBeenCalled();
  });

  it("sends no description when it is left empty", async () => {
    mocks.createOption.mockResolvedValue(
      option("difficulty", "x", "X", { system: false }),
    );
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "Custom" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add value" }));
    await waitFor(() => expect(mocks.createOption).toHaveBeenCalled());
    expect(mocks.createOption.mock.calls[0][1].description).toBeNull();
  });

  it("keeps the dialog open and shows the error when the server refuses", async () => {
    mocks.createOption.mockRejectedValue(new Error("nope"));
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "Custom" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add value" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("can be cancelled without calling the server", async () => {
    const dialog = await openAdd();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.createOption).not.toHaveBeenCalled();
  });

  it("names the thing being added for each list", async () => {
    load(optionSets());
    renderWithProviders(<OptionsManager kind="archive_reason" />);
    await screen.findByText("Outdated");
    fireEvent.click(screen.getByRole("button", { name: /Add value/ }));
    expect(
      await screen.findByRole("heading", { name: "Add a archive reason" }),
    ).toBeInTheDocument();
  });
});

describe("editing a value", () => {
  async function openEdit(name: string) {
    load(withCustom());
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    fireEvent.click(screen.getByRole("button", { name: `Edit ${name}` }));
    return screen.findByRole("dialog");
  }

  it("sends only what changed", async () => {
    mocks.updateOption.mockResolvedValue(
      option("difficulty", "expert", "Principal", { system: false }),
    );
    const dialog = await openEdit("Expert");
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Expert");
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "Principal" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() => expect(mocks.updateOption).toHaveBeenCalledTimes(1));
    expect(mocks.updateOption).toHaveBeenCalledWith("difficulty", "expert", {
      name: "Principal",
    });
  });

  it("does not call the server when nothing changed", async () => {
    const dialog = await openEdit("Expert");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.updateOption).not.toHaveBeenCalled();
  });

  it("clears a description by sending null", async () => {
    mocks.updateOption.mockResolvedValue(
      option("difficulty", "expert", "Expert", { system: false }),
    );
    const dialog = await openEdit("Expert");
    fireEvent.change(within(dialog).getByLabelText("Description"), {
      target: { value: "" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() => expect(mocks.updateOption).toHaveBeenCalled());
    expect(mocks.updateOption).toHaveBeenCalledWith("difficulty", "expert", {
      description: null,
    });
  });

  it("lets the name stay the same while another value cannot take it", async () => {
    const dialog = await openEdit("Expert");
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "Trivia" },
    });
    expect(
      within(dialog).getByText("Another value already has this name."),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Save changes" }),
    ).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "EXPERT" },
    });
    expect(
      within(dialog).queryByText("Another value already has this name."),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Save changes" }),
    ).toBeEnabled();
  });

  it("offers the hidden switch on lists that can hide values, hides it for statuses", async () => {
    const dialog = await openEdit("Easy");
    expect(
      within(dialog).getByRole("switch", { name: "Hide from pickers" }),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("does not offer the hidden switch for a status", async () => {
    load(optionSets());
    renderWithProviders(<OptionsManager kind="status" />);
    await screen.findByText("Draft");
    fireEvent.click(screen.getByRole("button", { name: "Edit Draft" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("switch")).not.toBeInTheDocument();
  });

  it("hides a built-in value with one click", async () => {
    mocks.updateOption.mockResolvedValue(
      option("difficulty", "easy", "Easy", { hidden: true }),
    );
    load(withCustom());
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    fireEvent.click(screen.getByRole("button", { name: "Hide Easy" }));
    await waitFor(() =>
      expect(mocks.updateOption).toHaveBeenCalledWith("difficulty", "easy", {
        hidden: true,
      }),
    );
  });

  it("resets a customised built-in value", async () => {
    mocks.resetOption.mockResolvedValue(option("difficulty", "hard", "Hard"));
    load(withCustom());
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    fireEvent.click(screen.getByRole("button", { name: /Reset Brutal/ }));
    await waitFor(() =>
      expect(mocks.resetOption).toHaveBeenCalledWith("difficulty", "hard"),
    );
  });
});

describe("deleting a value", () => {
  async function openDelete(name: string, sets = withCustom()) {
    load(sets);
    renderWithProviders(<OptionsManager kind="difficulty" />);
    await screen.findByText("Expert");
    fireEvent.click(screen.getByRole("button", { name: `Delete ${name}` }));
    return screen.findByRole("dialog");
  }

  it("says how many questions use the value and moves them nowhere by default", async () => {
    mocks.deleteOption.mockResolvedValue({ questions_updated: 3 });
    const dialog = await openDelete("Expert");
    expect(
      within(dialog).getByText("3 questions use this value."),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete value" }),
    );
    await waitFor(() =>
      expect(mocks.deleteOption).toHaveBeenCalledWith(
        "difficulty",
        "expert",
        null,
      ),
    );
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(String(mocks.success.mock.calls[0][0])).toContain(
      "3 questions updated",
    );
  });

  it("moves the questions to the chosen value", async () => {
    mocks.deleteOption.mockResolvedValue({ questions_updated: 3 });
    const dialog = await openDelete("Expert");
    fireEvent.keyDown(
      within(dialog).getByRole("combobox", { name: "Move those questions to" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(await screen.findByRole("option", { name: "Easy" }), {
      key: "Enter",
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete value" }),
    );
    await waitFor(() =>
      expect(mocks.deleteOption).toHaveBeenCalledWith(
        "difficulty",
        "expert",
        "easy",
      ),
    );
  });

  it("does not offer the value itself or a hidden one as the target", async () => {
    const sets = optionSets({
      difficulty: [
        option("difficulty", "easy", "Easy"),
        option("difficulty", "hard", "Hard", { hidden: true, position: 10 }),
        option("difficulty", "expert", "Expert", {
          system: false,
          usage: 2,
          position: 20,
        }),
      ],
    });
    const dialog = await openDelete("Expert", sets);
    fireEvent.keyDown(
      within(dialog).getByRole("combobox", { name: "Move those questions to" }),
      { key: "ArrowDown" },
    );
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "No difficulty",
      "Easy",
    ]);
  });

  it("skips the choice when nothing uses the value", async () => {
    mocks.deleteOption.mockResolvedValue({ questions_updated: 0 });
    const dialog = await openDelete("Trivia");
    expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(/nothing else changes/),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete value" }),
    );
    await waitFor(() =>
      expect(mocks.deleteOption).toHaveBeenCalledWith(
        "difficulty",
        "trivia",
        null,
      ),
    );
  });

  it("can be cancelled", async () => {
    const dialog = await openDelete("Expert");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.deleteOption).not.toHaveBeenCalled();
  });

  it("reports a failure and stays open", async () => {
    mocks.deleteOption.mockRejectedValue(new Error("nope"));
    const dialog = await openDelete("Trivia");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete value" }),
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("only moves a status to another custom status, or back to automatic", async () => {
    const sets = optionSets({
      status: [
        option("status", "draft", "Draft"),
        option("status", "ready", "Ready", { position: 10 }),
        option("status", "in_review", "In review", {
          system: false,
          usage: 5,
          position: 20,
        }),
        option("status", "blocked", "Blocked", { system: false, position: 30 }),
      ],
    });
    load(sets);
    renderWithProviders(<OptionsManager kind="status" />);
    await screen.findByText("In review");
    fireEvent.click(screen.getByRole("button", { name: "Delete In review" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(
      within(dialog).getByRole("combobox", { name: "Move those questions to" }),
      { key: "ArrowDown" },
    );
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "Back to automatic",
      "Blocked",
    ]);
  });
});

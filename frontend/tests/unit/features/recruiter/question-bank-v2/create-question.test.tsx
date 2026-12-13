import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateQuestion } from "@/features/recruiter/question-bank-v2/components/create-question";
import type { BankPrefs } from "@/features/recruiter/question-bank-v2/api/types";
import {
  option,
  optionSets,
  polyfillSelect,
  prefs,
  renderWithProviders,
  USER,
} from "./fixtures";

const mocks = vi.hoisted(() => ({
  getOptionSets: vi.fn(),
  getPreferences: vi.fn(),
  getMyEntitlements: vi.fn(),
  listLabels: vi.fn(),
  listCustomFields: vi.fn(),
  create: vi.fn(),
  listRubrics: vi.fn(),
  listTopics: vi.fn(),
  push: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getOptionSets: mocks.getOptionSets,
  getPreferences: mocks.getPreferences,
  getMyEntitlements: mocks.getMyEntitlements,
  listLabels: mocks.listLabels,
  listCustomFields: mocks.listCustomFields,
}));
vi.mock(
  "@/features/recruiter/reusable-bank/api/reusable-bank",
  async (orig) => ({
    ...(await orig<
      typeof import("@/features/recruiter/reusable-bank/api/reusable-bank")
    >()),
    createReusableQuestion: mocks.create,
    listReusableBankTopics: mocks.listTopics,
  }),
);
vi.mock("@/features/rubrics/api/rubrics", async (orig) => ({
  ...(await orig<typeof import("@/features/rubrics/api/rubrics")>()),
  listActiveRubrics: mocks.listRubrics,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));

polyfillSelect();

const sets = () =>
  optionSets({
    difficulty: [
      option("difficulty", "easy", "Easy"),
      option("difficulty", "hard", "Hard", { hidden: true, position: 10 }),
      option("difficulty", "expert", "Expert", {
        system: false,
        position: 20,
        color: "#7c3aed",
      }),
    ],
    question_type: [
      option("question_type", "conceptual", "Conceptual"),
      option("question_type", "case_study", "Case study", {
        system: false,
        position: 10,
      }),
    ],
  });

function load(p: BankPrefs = prefs()) {
  mocks.getOptionSets.mockResolvedValue(sets());
  mocks.getPreferences.mockResolvedValue(p);
  mocks.getMyEntitlements.mockResolvedValue([]);
  mocks.listLabels.mockResolvedValue([
    {
      id: "l1",
      name: "Backend",
      slug: "backend",
      color: "#0d9488",
      system: false,
      usage_count: 0,
    },
    {
      id: "l2",
      name: "Old",
      slug: "old",
      color: "#999999",
      system: false,
      usage_count: 0,
      archived_at: "2026-01-01T00:00:00Z",
    },
  ]);
  mocks.listCustomFields.mockResolvedValue([]);
  mocks.listRubrics.mockResolvedValue([]);
  mocks.listTopics.mockResolvedValue([]);
  mocks.create.mockResolvedValue({ id: "new-id" });
}

beforeEach(() => vi.clearAllMocks());

async function renderForm(p?: BankPrefs, fields: unknown[] = []) {
  load(p);
  mocks.listCustomFields.mockResolvedValue(fields);
  renderWithProviders(<CreateQuestion />);
  await screen.findByLabelText("Question");
  await waitFor(() => expect(mocks.getPreferences).toHaveBeenCalled());
}

const write = (text: string) =>
  fireEvent.change(screen.getByLabelText("Question"), {
    target: { value: text },
  });
const submit = () =>
  screen.getByRole("button", { name: /Save as draft|Create question/ });

async function pick(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), {
    key: "ArrowDown",
  });
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), {
    key: "Enter",
  });
}

describe("new question form: custom fields and layout", () => {
  const client = {
    id: "f1",
    key: "client",
    name: "Client",
    type: "text",
    options: [],
    required: true,
    system: false,
    position: 0,
  };

  it("asks for a required custom field and blocks saving until it has a value", async () => {
    await renderForm(undefined, [client]);
    write("How do you find a goroutine leak?");
    await screen.findByLabelText("Client");
    expect(submit()).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Still needed: Client",
    );
    const input = screen.getByLabelText("Client");
    fireEvent.change(input, { target: { value: "Acme" } });
    fireEvent.blur(input);
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0][0].custom_fields).toEqual({
      client: "Acme",
    });
  });

  it("shows how far the question is from ready", async () => {
    await renderForm();
    const bar = screen.getByRole("progressbar", { name: "Ready to use" });
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    write("How do you find a goroutine leak?");
    expect(bar).toHaveAttribute("aria-valuenow", "1");
  });
});

describe("new question form", () => {
  it("offers the account's difficulties, without the hidden ones", async () => {
    await renderForm();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Difficulty" }), {
      key: "ArrowDown",
    });
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual(["None", "Easy", "Expert"]);
  });

  it("offers the account's own question types", async () => {
    await renderForm();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Type" }), {
      key: "ArrowDown",
    });
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual(["None", "Conceptual", "Case study"]);
  });

  it("sends the chosen custom keys when the question is created", async () => {
    await renderForm();
    write("What is a goroutine leak?");
    await pick("Difficulty", "Expert");
    await pick("Type", "Case study");
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    const body = mocks.create.mock.calls[0][0];
    expect(body.difficulty).toBe("expert");
    expect(body.question_type).toBe("case_study");
    expect(body.content).toBe("What is a goroutine leak?");
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  });

  it("pre-fills the account's defaults once", async () => {
    const base = prefs();
    await renderForm({
      ...base,
      defaults: {
        ...base.defaults,
        difficulty: "expert",
        question_type: "case_study",
        label_ids: ["l1"],
      },
    });
    expect(await screen.findByText("Backend")).toBeInTheDocument();
    write("Prefilled question");
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    const body = mocks.create.mock.calls[0][0];
    expect(body.difficulty).toBe("expert");
    expect(body.question_type).toBe("case_study");
    expect(body.tags).toEqual(["backend"]);
  });

  it("ignores a default that no longer exists or is hidden, and archived labels", async () => {
    const base = prefs();
    await renderForm({
      ...base,
      defaults: {
        ...base.defaults,
        difficulty: "insane",
        question_type: "ghost",
        label_ids: ["l2"],
      },
    });
    write("No stale defaults");
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    const body = mocks.create.mock.calls[0][0];
    expect(body.difficulty).toBeNull();
    expect(body.question_type).toBeNull();
    expect(body.tags).toEqual([]);
  });

  it("does not overwrite a choice the user already made with the defaults", async () => {
    // preferences arrive after the user started typing and choosing
    load();
    let release: (p: BankPrefs) => void = () => {};
    mocks.getPreferences.mockReturnValue(
      new Promise<BankPrefs>((r) => (release = r)),
    );
    renderWithProviders(<CreateQuestion />);
    await screen.findByLabelText("Question");
    write("Typed before the defaults arrived");
    const base = prefs();
    release({ ...base, defaults: { ...base.defaults, difficulty: "easy" } });
    await waitFor(() =>
      expect(
        screen.getAllByRole("combobox").some((c) => c.textContent === "Easy"),
      ).toBe(true),
    );
    expect(screen.getByLabelText("Question")).toHaveValue(
      "Typed before the defaults arrived",
    );
  });
});

describe("required fields", () => {
  it("marks them and blocks saving until they have a value", async () => {
    await renderForm(prefs({ required: ["difficulty", "topic"] }));
    expect(await screen.findAllByLabelText("Required")).toHaveLength(2);
    write("A question without a difficulty");
    expect(submit()).toBeDisabled();
    expect(
      screen.getByText(/Still needed: difficulty, topic/),
    ).toBeInTheDocument();
    await pick("Difficulty", "Easy");
    expect(screen.getByText(/Still needed: topic/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("does not nag before anything is typed", async () => {
    await renderForm(prefs({ required: ["difficulty"] }));
    expect(screen.queryByText(/Still needed/)).not.toBeInTheDocument();
  });

  it("allows saving when every required field is filled", async () => {
    await renderForm(prefs({ required: ["difficulty", "labels"] }));
    write("Complete question");
    fireEvent.click(screen.getByRole("button", { name: "Add label" }));
    fireEvent.click(await screen.findByText("Backend"));
    expect(submit()).toBeDisabled(); // still no difficulty
    expect(screen.getByText(/Still needed: difficulty/)).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await pick("Difficulty", "Expert");
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(screen.queryByText(/Still needed/)).not.toBeInTheDocument();
  });

  it("requires nothing by default", async () => {
    await renderForm();
    write("Just text");
    expect(submit()).toBeEnabled();
    expect(screen.queryAllByLabelText("Required")).toHaveLength(0);
  });
});

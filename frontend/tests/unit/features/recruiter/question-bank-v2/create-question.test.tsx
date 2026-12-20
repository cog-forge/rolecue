import { AxiosError, AxiosHeaders } from "axios";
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
  patchQuestion: vi.fn(),
  create: vi.fn(),
  listRubrics: vi.fn(),
  listTopics: vi.fn(),
  replace: vi.fn(),
  search: new URLSearchParams(),
  getQuestion: vi.fn(),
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
  patchQuestion: mocks.patchQuestion,
  getQuestion: mocks.getQuestion,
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
  useRouter: () => ({ push: vi.fn(), replace: mocks.replace }),
  useSearchParams: () => mocks.search,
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
  mocks.patchQuestion.mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000777",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.search = new URLSearchParams();
});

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

  it("asks before Cancel throws away what was typed, and not when nothing was", async () => {
    await renderForm();
    fireEvent.click(screen.getByRole("link", { name: "Cancel" }));
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    write("What is a goroutine leak?");
    fireEvent.click(screen.getByRole("link", { name: "Cancel" }));
    expect(await screen.findByText("Leave without saving?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Stay on this page" }));
    await waitFor(() =>
      expect(screen.queryByText("Leave without saving?")).toBeNull(),
    );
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
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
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

describe("duplicate conflict replace existing", () => {
  it("patches metadata, labels, rubric, and custom fields and gives toast feedback", async () => {
    const existingId = "00000000-0000-4000-8000-000000000777";
    const rubricId = "00000000-0000-4000-8000-000000000888";
    const clientField = {
      id: "f1",
      key: "client",
      name: "Client",
      type: "text",
      options: [],
      required: false,
      system: false,
      position: 0,
    };
    await renderForm(undefined, [clientField]);
    mocks.listRubrics.mockResolvedValue([
      { id: rubricId, name: "Core rubric" },
    ]);

    const conflictErr = new AxiosError(
      "Conflict",
      "ERR_BAD_RESPONSE",
      undefined,
      undefined,
      {
        status: 409,
        statusText: "Conflict",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: "QUESTION_BANK_DUPLICATE_ACTIVE",
            details: {
              existing: {
                id: existingId,
                content: "Old question",
                rubric_id: null,
                expected_answer: null,
                tags: [],
                level_id: null,
                difficulty: null,
                question_type: null,
                updated_at: "2026-12-08T10:00:00Z",
              },
              similarity_score: 1,
            },
          },
        },
      },
    );
    mocks.create.mockRejectedValueOnce(conflictErr);

    write("Updated question text");
    fireEvent.change(screen.getByLabelText("Reference answer"), {
      target: { value: "Updated answer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add label" }));
    fireEvent.click(await screen.findByText("Backend"));
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await pick("Difficulty", "Expert");
    await pick("Type", "Case study");
    const customInput = await screen.findByLabelText("Client");
    fireEvent.change(customInput, { target: { value: "Acme" } });
    fireEvent.blur(customInput);

    fireEvent.click(submit());

    const replaceBtn = await screen.findByRole("button", {
      name: /Replace existing/i,
    });
    fireEvent.click(replaceBtn);

    await waitFor(() => expect(mocks.patchQuestion).toHaveBeenCalledTimes(1));
    expect(mocks.patchQuestion).toHaveBeenCalledWith(
      existingId,
      expect.objectContaining({
        expected_updated_at: "2026-12-08T10:00:00Z",
        content: "Updated question text",
        expected_answer: "Updated answer",
        difficulty: "expert",
        question_type: "case_study",
        label_ids: ["l1"],
        custom_fields: { client: "Acme" },
      }),
    );
    await waitFor(() =>
      expect(mocks.success).toHaveBeenCalledWith("Existing question updated"),
    );
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith("/recruiter/question-bank"),
    );
  });
});

function refused(code: string, message: string, details?: unknown) {
  return new AxiosError(
    "Bad Request",
    "ERR_BAD_REQUEST",
    undefined,
    undefined,
    {
      status: 400,
      statusText: "Bad Request",
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: { success: false, error: { code, message, details } },
    },
  );
}

describe("server field errors", () => {
  it("shows the API's content-length error under the content field and moves focus to it", async () => {
    await renderForm();
    mocks.create.mockRejectedValueOnce(
      refused(
        "QUESTION_CONTENT_LENGTH",
        "content must contain 1 to 1000 characters",
      ),
    );
    write("What is a goroutine leak?");
    screen.getByLabelText("Reference answer").focus();
    fireEvent.click(submit());

    const field = screen.getByLabelText("Question");
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    const message = screen.getByText(
      "A question must be between 1 and 1,000 characters. Shorten it and try again.",
    );
    expect(message).toHaveAttribute("role", "alert");
    expect(field).toHaveAttribute("aria-describedby", message.id);
    await waitFor(() => expect(field).toHaveFocus());
    expect(mocks.error).not.toHaveBeenCalled();
    // The draft is kept, and editing the field retires its message.
    expect(field).toHaveValue("What is a goroutine leak?");
    fireEvent.change(field, { target: { value: "What is a goroutine?" } });
    expect(field).not.toHaveAttribute("aria-invalid", "true");
    expect(message).not.toBeInTheDocument();
  });

  it("keeps the generic message for an error that names no field", async () => {
    await renderForm();
    mocks.create.mockRejectedValueOnce(
      refused("VALIDATION_ERROR", "invalid request"),
    );
    write("What is a goroutine leak?");
    fireEvent.click(submit());

    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith(
        "Some of the information isn't valid. Check it and try again.",
      ),
    );
    expect(screen.getByLabelText("Question")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});

describe("duplicating a question", () => {
  const original = {
    id: "00000000-0000-4000-8000-000000000027",
    key: "QB-27",
    content: "Explain how closures capture variables in Go.",
    expected_answer: "They capture by reference.",
    rubric_id: null,
    topic_id: null,
    level_id: null,
    difficulty: null,
    question_type: null,
    labels: [],
    custom_fields: {},
  };

  async function renderDuplicate() {
    mocks.search = new URLSearchParams({ from: "QB-27" });
    mocks.getQuestion.mockResolvedValue(original);
    await renderForm();
    await waitFor(() =>
      expect(screen.getByLabelText("Question")).toHaveValue(original.content),
    );
  }

  it("starts from a copy of the original and asks for different text", async () => {
    await renderDuplicate();
    expect(screen.getByLabelText("Question")).toHaveValue(original.content);
    expect(screen.getByText(/It still matches QB-27/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it("treats a change of case, spacing or punctuation as the same text", async () => {
    await renderDuplicate();
    write("  EXPLAIN how closures   capture variables in Go?! ");
    expect(screen.getByText(/It still matches QB-27/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it("saves once the text really differs", async () => {
    await renderDuplicate();
    write("Explain how closures capture loop variables in Go 1.22.");
    expect(screen.queryByText(/It still matches QB-27/)).toBeNull();
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      content: "Explain how closures capture loop variables in Go 1.22.",
      expected_answer: "They capture by reference.",
    });
  });

  it("shows an error, not a save-anyway choice, when the API finds identical text", async () => {
    await renderDuplicate();
    write("Explain closures in Go.");
    mocks.create.mockRejectedValue(
      new AxiosError("Conflict", "ERR_BAD_RESPONSE", undefined, undefined, {
        status: 409,
        statusText: "Conflict",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: "QUESTION_BANK_DUPLICATE_ACTIVE",
            message: "an identical active question already exists",
            details: {
              similarity_score: 1,
              existing: {
                id: "00000000-0000-4000-8000-000000000555",
                content: "Explain closures in Go.",
                rubric_id: null,
                expected_answer: null,
                tags: [],
                topic_id: null,
                topic_name: null,
                topic_path: null,
                level_id: null,
                difficulty: null,
                question_type: null,
                updated_at: "2026-12-02T10:00:00Z",
              },
            },
          },
        },
      }),
    );
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());
    expect(
      await screen.findByText(/already exists in your bank/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(submit()).toBeDisabled();
  });
});

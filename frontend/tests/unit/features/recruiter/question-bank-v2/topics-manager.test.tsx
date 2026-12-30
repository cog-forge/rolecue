import { AxiosError, AxiosHeaders } from "axios";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TopicsManager } from "@/features/recruiter/question-bank-v2/components/topics-manager";
import { renderWithProviders, USER } from "./fixtures";

const mocks = vi.hoisted(() => ({
  listTopics: vi.fn(),
  createSubtopic: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock(
  "@/features/recruiter/reusable-bank/api/reusable-bank",
  async (orig) => ({
    ...(await orig<
      typeof import("@/features/recruiter/reusable-bank/api/reusable-bank")
    >()),
    listReusableBankTopics: mocks.listTopics,
    createCustomSubtopic: mocks.createSubtopic,
  }),
);
vi.mock("@/lib/api/client", () => ({
  apiClient: { patch: mocks.patch, delete: mocks.del },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));

const topic = (
  id: string,
  name: string,
  parent: string | null,
  extra: Record<string, unknown> = {},
) => ({
  id,
  parent_id: parent,
  depth: parent ? 2 : 1,
  slug: name.toLowerCase(),
  name,
  path: `/${name.toLowerCase()}`,
  is_custom: false,
  question_count: 0,
  ...extra,
});

const data = () => [
  topic("t1", "Software Engineering", null, { question_count: 12 }),
  topic("t2", "Backend", "t1", { question_count: 5 }),
  topic("t3", "Go", "t2", { question_count: 0 }),
  topic("t4", "My arrays", "t2", { is_custom: true, question_count: 3 }),
  topic("t5", "Data & AI", null),
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listTopics.mockResolvedValue(data());
  mocks.createSubtopic.mockResolvedValue({
    id: "n1",
    parent_id: "t2",
    name: "New",
    is_custom: true,
  });
  mocks.patch.mockResolvedValue({});
  mocks.del.mockResolvedValue({});
});

async function expand(name: string) {
  const row = (await screen.findByText(name)).closest("li") as HTMLElement;
  fireEvent.click(within(row).getAllByRole("button", { name: "Expand" })[0]);
  return row;
}

describe("topics tree", () => {
  it("shows the question count right after the topic name", async () => {
    renderWithProviders(<TopicsManager />);
    const root = (await screen.findByText("Software Engineering")).closest(
      "div",
    ) as HTMLElement;
    const name = within(root).getByText("Software Engineering");
    const count = within(root).getByText("12");
    // the count is the next element after the name, not pushed to the far edge
    expect(name.nextElementSibling).toBe(count);
  });

  it("does not label topics as mine", async () => {
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    await expand("Backend");
    expect(await screen.findByText("My arrays")).toBeInTheDocument();
    expect(screen.queryByText(/^mine$/i)).not.toBeInTheDocument();
  });

  it("uses icon-only actions that still have a name", async () => {
    renderWithProviders(<TopicsManager />);
    await screen.findByText("Software Engineering");
    for (const btn of screen.getAllByRole("button", {
      name: /Add sub-topic/i,
    })) {
      expect(btn.textContent?.trim()).toBe("");
    }
  });

  it("offers rename and delete only on the account's own topics", async () => {
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const backend = await expand("Backend");
    const own = within(backend)
      .getByText("My arrays")
      .closest("div") as HTMLElement;
    expect(
      within(own).getByRole("button", { name: "Rename" }),
    ).toBeInTheDocument();
    expect(
      within(own).getByRole("button", { name: "Delete" }),
    ).toBeInTheDocument();
    const shared = within(backend)
      .getByText("Go")
      .closest("div") as HTMLElement;
    expect(
      within(shared).queryByRole("button", { name: "Rename" }),
    ).not.toBeInTheDocument();
    expect(
      within(shared).queryByRole("button", { name: "Delete" }),
    ).not.toBeInTheDocument();
    expect(
      within(shared).getByRole("button", { name: /Add sub-topic/i }),
    ).toBeInTheDocument();
  });

  it("hides the expand control on a topic without children", async () => {
    renderWithProviders(<TopicsManager />);
    const leaf = (await screen.findByText("Data & AI")).closest(
      "div",
    ) as HTMLElement;
    expect(
      within(leaf).getByRole("button", { name: "Expand", hidden: true }),
    ).toHaveClass("invisible");
  });

  it("does not colour the tree by depth", async () => {
    const { container } = renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const html = container.innerHTML;
    for (const colour of [
      "sky-",
      "emerald-",
      "amber-",
      "teal-",
      "fuchsia-",
      "orange-",
    ]) {
      expect(html).not.toContain(colour);
    }
  });

  it("draws a corner on the last sibling and a rail through the others", async () => {
    const { container } = renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    await expand("Backend");
    const rails = [...container.querySelectorAll("li li li > span.w-px")];
    expect(rails.length).toBe(2);
    expect(rails[0].className).toContain("h-full");
    expect(rails[1].className).toContain("h-4");
  });
});

describe("topics editing", () => {
  it("adds a subtopic under the chosen topic", async () => {
    renderWithProviders(<TopicsManager />);
    const root = (await screen.findByText("Data & AI")).closest(
      "div",
    ) as HTMLElement;
    fireEvent.click(
      within(root).getByRole("button", { name: /Add sub-topic/i }),
    );
    fireEvent.change(await screen.findByLabelText("Topic name"), {
      target: { value: "  Pipelines " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(mocks.createSubtopic).toHaveBeenCalledWith({
        parent_id: "t5",
        name: "Pipelines",
      }),
    );
  });

  it("does not add an empty name", async () => {
    renderWithProviders(<TopicsManager />);
    const root = (await screen.findByText("Data & AI")).closest(
      "div",
    ) as HTMLElement;
    fireEvent.click(
      within(root).getByRole("button", { name: /Add sub-topic/i }),
    );
    fireEvent.change(await screen.findByLabelText("Topic name"), {
      target: { value: "   " },
    });
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(mocks.createSubtopic).not.toHaveBeenCalled();
  });

  it("renames an own topic", async () => {
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const backend = await expand("Backend");
    const own = within(backend)
      .getByText("My arrays")
      .closest("div") as HTMLElement;
    fireEvent.click(within(own).getByRole("button", { name: "Rename" }));
    const input = await screen.findByLabelText("Topic name");
    expect(input).toHaveValue("My arrays");
    fireEvent.change(input, { target: { value: "Arrays and slices" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith(
        "/recruiter/question-bank/topics/t4",
        { name: "Arrays and slices" },
      ),
    );
  });

  it("shows a refused topic name under the name box instead of a toast", async () => {
    mocks.patch.mockRejectedValueOnce(
      new AxiosError("Bad Request", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 400,
        statusText: "Bad Request",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: "QUESTION_TOPIC_NAME_LENGTH",
            message: "topic name must be 1 to 80 characters",
          },
        },
      }),
    );
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const backend = await expand("Backend");
    const own = within(backend)
      .getByText("My arrays")
      .closest("div") as HTMLElement;
    fireEvent.click(within(own).getByRole("button", { name: "Rename" }));
    const input = await screen.findByLabelText("Topic name");
    fireEvent.change(input, { target: { value: "x".repeat(81) } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const message = await screen.findByText(
      "A topic name must be between 1 and 80 characters.",
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", message.id);
    await waitFor(() => expect(input).toHaveFocus());
    expect(mocks.error).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Arrays" } });
    expect(message).not.toBeInTheDocument();
  });

  it("asks for confirmation before deleting an own topic and cancels cleanly", async () => {
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const backend = await expand("Backend");
    const own = within(backend)
      .getByText("My arrays")
      .closest("div") as HTMLElement;
    fireEvent.click(within(own).getByRole("button", { name: "Delete" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/Delete “My arrays”\?/),
    ).toBeInTheDocument();
    expect(mocks.del).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.del).not.toHaveBeenCalled();
  });

  it("deletes an own topic after confirmation and reports it", async () => {
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const backend = await expand("Backend");
    const own = within(backend)
      .getByText("My arrays")
      .closest("div") as HTMLElement;
    fireEvent.click(within(own).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete topic" }),
    );
    await waitFor(() =>
      expect(mocks.del).toHaveBeenCalledWith(
        "/recruiter/question-bank/topics/t4",
      ),
    );
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  });

  it("shows the server's refusal when a topic cannot be deleted", async () => {
    mocks.del.mockRejectedValue(new Error("in use"));
    renderWithProviders(<TopicsManager />);
    await expand("Software Engineering");
    const backend = await expand("Backend");
    const own = within(backend)
      .getByText("My arrays")
      .closest("div") as HTMLElement;
    fireEvent.click(within(own).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete topic" }),
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
  });

  it("shows an empty state", async () => {
    mocks.listTopics.mockResolvedValue([]);
    renderWithProviders(<TopicsManager />);
    expect(await screen.findByText(/no topics/i)).toBeInTheDocument();
  });

  it("adds a top-level custom topic without a parent_id", async () => {
    mocks.createSubtopic.mockResolvedValueOnce({
      id: "root1",
      parent_id: null,
      depth: 1,
      slug: "company-culture",
      name: "Company Culture",
      path: "/company-culture",
      is_custom: true,
      question_count: 0,
    });
    renderWithProviders(<TopicsManager />);
    await screen.findByText("Software Engineering");
    fireEvent.click(screen.getByRole("button", { name: "Add topic" }));
    fireEvent.change(await screen.findByLabelText("Topic name"), {
      target: { value: "  Company Culture " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(mocks.createSubtopic).toHaveBeenCalledWith({
        name: "Company Culture",
      }),
    );
  });

  it("hides the add sub-topic button at depth 8 and allows editing own top-level topics", async () => {
    mocks.listTopics.mockResolvedValue([
      topic("r1", "My Custom Root", null, { depth: 1, is_custom: true }),
      topic("d8", "Deepest Leaf", "r1", { depth: 8, is_custom: true }),
    ]);
    renderWithProviders(<TopicsManager />);
    const rootRow = (await screen.findByText("My Custom Root")).closest(
      "div",
    ) as HTMLElement;
    expect(
      within(rootRow).getByRole("button", { name: "Rename" }),
    ).toBeInTheDocument();
    expect(
      within(rootRow).getByRole("button", { name: "Delete" }),
    ).toBeInTheDocument();
    await expand("My Custom Root");
    const deepRow = (await screen.findByText("Deepest Leaf")).closest(
      "div",
    ) as HTMLElement;
    expect(
      within(deepRow).queryByRole("button", { name: /Add sub-topic/i }),
    ).not.toBeInTheDocument();
  });
});

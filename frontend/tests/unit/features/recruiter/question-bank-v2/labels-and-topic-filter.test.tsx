import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LabelsManager } from "@/features/recruiter/question-bank-v2/components/bank-settings";
import { FieldEditor } from "@/features/recruiter/question-bank-v2/filters/filter-bar";
import type {
  FacetOption,
  FieldDescriptor,
  Label,
} from "@/features/recruiter/question-bank-v2/api/types";
import { renderWithProviders, USER } from "./fixtures";

const mocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  getFieldOptions: vi.fn(),
}));

vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getFieldOptions: mocks.getFieldOptions,
}));

const label = (over: Partial<Label> = {}): Label => ({
  id: "l1",
  name: "Backend",
  slug: "backend",
  color: "teal",
  system: false,
  usage_count: 3,
  ...over,
});

function setup(
  rows: Label[],
  deleteLabel = vi.fn().mockResolvedValue({ questions_detached: 3 }),
) {
  const api = {
    listLabels: vi.fn().mockResolvedValue(rows),
    createLabel: vi.fn(),
    updateLabel: vi.fn(),
    deleteLabel,
  };
  renderWithProviders(<LabelsManager scope="owner" api={api} />);
  return api;
}

describe("LabelsManager delete", () => {
  beforeEach(() => vi.clearAllMocks());

  it("offers Delete, never Archive", async () => {
    setup([label()]);
    await screen.findByText("Backend");
    expect(screen.getByRole("button", { name: /delete/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /archive/i })).toBeNull();
  });

  it("asks first, says how many questions lose the label, and deletes only on confirm", async () => {
    const api = setup([label()]);
    await screen.findByText("Backend");
    fireEvent.click(screen.getByRole("button", { name: /delete/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delete Backend?")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/removes the label from 3 questions/i),
    ).toBeInTheDocument();
    expect(api.deleteLabel).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete label" }),
    );
    await waitFor(() => expect(api.deleteLabel).toHaveBeenCalledWith("l1"));
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  });

  it("cancel keeps the label", async () => {
    const api = setup([label()]);
    await screen.findByText("Backend");
    fireEvent.click(screen.getByRole("button", { name: /delete/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.deleteLabel).not.toHaveBeenCalled();
  });

  it("shows the server error and keeps the dialog usable when delete fails", async () => {
    const api = setup([label()], vi.fn().mockRejectedValue(new Error("boom")));
    await screen.findByText("Backend");
    fireEvent.click(screen.getByRole("button", { name: /delete/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete label" }),
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(api.deleteLabel).toHaveBeenCalledTimes(1);
  });

  it("system labels cannot be deleted by a recruiter", async () => {
    setup([label({ system: true })]);
    await screen.findByText("Backend");
    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
  });

  it("an unused label says so", async () => {
    setup([label({ usage_count: 0 })]);
    await screen.findByText("Backend");
    fireEvent.click(screen.getByRole("button", { name: /delete/i }));
    expect(
      await screen.findByText(/not used by any question/i),
    ).toBeInTheDocument();
  });
});

describe("topic filter is a tree", () => {
  const field = {
    key: "topic",
    name: "Topic",
    type: "ref",
    operators: ["in", "not_in", "empty", "not_empty"],
    source: "builtin",
    pinned: true,
    hidden: false,
    sortable: false,
  } as FieldDescriptor;

  it("keeps the server order and draws a branch for nested topics", async () => {
    const opts: FacetOption[] = [
      { id: "z", label: "Zebra", count: 2, depth: 1 },
      { id: "a", label: "Alpha child", count: 1, depth: 2 },
      { id: "b", label: "Beta", count: 1, depth: 1 },
    ];
    mocks.getFieldOptions.mockResolvedValue(opts);
    const { container } = renderWithProviders(
      <FieldEditor field={field} filter={{}} onChange={() => {}} />,
    );
    await screen.findByText("Alpha child");
    const names = screen
      .getAllByRole("checkbox")
      .map((c) => c.closest("label")?.textContent ?? "");
    expect(names[0]).toContain("Zebra");
    expect(names[1]).toContain("Alpha child");
    expect(names[2]).toContain("Beta");
    // Only the nested row carries a branch connector.
    expect(container.querySelectorAll("span.rounded-bl-md")).toHaveLength(1);
  });

  it("other lists stay alphabetical with no connectors", async () => {
    mocks.getFieldOptions.mockResolvedValue([
      { id: "z", label: "Zed", count: 1 },
      { id: "a", label: "Alpha", count: 1 },
    ]);
    const { container } = renderWithProviders(
      <FieldEditor
        field={{ ...field, key: "labels", type: "multi_ref" }}
        filter={{}}
        onChange={() => {}}
      />,
    );
    await screen.findByText("Alpha");
    const names = screen
      .getAllByRole("checkbox")
      .map((c) => c.closest("label")?.textContent ?? "");
    expect(names[0]).toContain("Alpha");
    expect(container.querySelectorAll("span.rounded-bl-md")).toHaveLength(0);
  });

  it("the option list is a scroll container", async () => {
    mocks.getFieldOptions.mockResolvedValue(
      Array.from({ length: 60 }, (_, i) => ({
        id: `l${i}`,
        label: `Label ${i}`,
        count: 1,
      })),
    );
    renderWithProviders(
      <FieldEditor
        field={{ ...field, key: "labels", type: "multi_ref" }}
        filter={{}}
        onChange={() => {}}
      />,
    );
    await screen.findByText("Label 0");
    const list = screen.getAllByRole("checkbox")[0].closest("ul")!;
    expect(list.className).toContain("overflow-y-auto");
    expect(list.className).toMatch(/max-h-/);
  });
});

describe("LabelsManager multi-select", () => {
  beforeEach(() => vi.clearAllMocks());
  const rows = [
    label({ id: "a", name: "Alpha", usage_count: 2 }),
    label({ id: "b", name: "Beta", usage_count: 1 }),
    label({ id: "s", name: "Shared", system: true, usage_count: 9 }),
  ];

  it("select all picks every label the user may delete, not system ones", async () => {
    setup(rows);
    await screen.findByText("Alpha");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 labels selected");
    expect(
      screen.queryByRole("checkbox", { name: "Select Shared" }),
    ).toBeNull();
  });

  it("deletes the chosen labels after one confirmation", async () => {
    const api = setup(rows);
    await screen.findByText("Alpha");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete 2 labels" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delete 2 labels?")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/removes the labels from 3 questions/i),
    ).toBeInTheDocument();
    expect(api.deleteLabel).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete 2 labels" }),
    );
    await waitFor(() => expect(api.deleteLabel).toHaveBeenCalledTimes(2));
    expect(api.deleteLabel).toHaveBeenCalledWith("a");
    expect(api.deleteLabel).toHaveBeenCalledWith("b");
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
  });

  it("reports labels that failed and keeps them selected", async () => {
    const del = vi
      .fn()
      .mockResolvedValueOnce({ questions_detached: 2 })
      .mockRejectedValueOnce(new Error("boom"));
    setup(rows, del);
    await screen.findByText("Alpha");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete 2 labels" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete 2 labels" }),
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(mocks.success).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("1 label selected"),
    );
  });
});

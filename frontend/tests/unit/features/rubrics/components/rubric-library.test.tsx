import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RubricLibrary } from "@/features/rubrics/components/rubric-library";
import type { Rubric } from "@/features/rubrics/schemas/rubric-schema";
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  metrics: vi.fn(),
  write: vi.fn(),
  copy: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/features/rubrics/api/rubrics", () => ({
  rubricKeys: {
    all: (id: string) => ["rubrics", id],
    active: (id: string) => ["rubrics", id, "active"],
    detail: (id: string, rubricId: string) => [
      "rubrics",
      id,
      "detail",
      rubricId,
    ],
  },
  listRubrics: mocks.list,
  getRubric: mocks.get,
  getRubricMetrics: mocks.metrics,
  writeRubric: mocks.write,
  copyRubric: mocks.copy,
  deleteRubric: mocks.remove,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "review-user" }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const metric = "22222222-2222-4222-8222-222222222222";
const rubric: Rubric = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Mechanism rubric",
  description: "",
  question_type: "concept_explanation",
  scope: "system",
  is_active: true,
  updated_at: "2026-11-11T06:00:00Z",
  created_at: "2026-11-11T06:00:00Z",
  criteria_count: 1,
  max_points: 3,
  is_own: false,
  can_manage: true,
  locked: false,
  reference_count: 0,
  criteria: [
    {
      id: metric,
      metric_id: metric,
      name: "Accuracy",
      max_points: 3,
      scoring_guide: "0 absent; 3 complete",
    },
  ],
};
function mount() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  renderWithIntl(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <RubricLibrary role="admin" />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return client;
}
async function edit() {
  await openRowMenu();
  fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
  await screen.findByLabelText("Scoring guide name");
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockResolvedValue({ items: [rubric], pagination: { total: 1 } });
  mocks.get.mockResolvedValue(rubric);
  mocks.metrics.mockResolvedValue([{ id: metric, name: "Accuracy" }]);
  mocks.write.mockResolvedValue(rubric);
});
// The row's secondary actions live in a "more" menu, which Radix opens on a keyboard press.
async function openRowMenu() {
  const trigger = await screen.findByRole("button", {
    name: /^More actions/,
  });
  fireEvent.keyDown(trigger, { key: "Enter" });
}

describe("rubric editor draft safety", () => {
  it("keeps the loaded draft token when background data advances", async () => {
    const client = mount();
    await edit();
    fireEvent.change(screen.getByLabelText("Scoring guide name"), {
      target: { value: "Local draft" },
    });
    mocks.get.mockResolvedValue({
      ...rubric,
      name: "Remote edit",
      updated_at: "2026-11-11T07:00:00Z",
    });
    await act(async () => {
      await client.refetchQueries({
        queryKey: ["rubrics", "review-user", "detail", rubric.id],
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Save scoring guide" }));
    await waitFor(() =>
      expect(mocks.write).toHaveBeenCalledWith({
        id: rubric.id,
        body: expect.objectContaining({
          name: "Local draft",
          updated_at: rubric.updated_at,
        }),
      }),
    );
  });
  it("preserves dirty fields and guards through failed background detail and metric refreshes", async () => {
    const client = mount();
    await edit();
    fireEvent.change(screen.getByLabelText("Scoring guide name"), {
      target: { value: "Retained draft" },
    });
    mocks.get.mockRejectedValue(new Error("offline"));
    mocks.metrics.mockRejectedValue(new Error("offline"));
    await act(async () => {
      await client.refetchQueries({ queryKey: ["rubrics", "review-user"] });
    });
    expect(screen.getByLabelText("Scoring guide name")).toHaveValue(
      "Retained draft",
    );
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to library" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("retries the metric catalog during creation without requesting a new-rubric detail", async () => {
    mocks.metrics
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([{ id: metric, name: "Accuracy" }]);
    mount();
    await screen.findByRole("button", { name: /^More actions/ });
    fireEvent.click(
      screen.getByRole("button", { name: "Create scoring guide" }),
    );
    await screen.findByRole("button", { name: "Try again" });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByLabelText("Scoring guide name");
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.metrics).toHaveBeenCalledTimes(2);
  });
  it("prevents competing editor navigation while a copy is pending", async () => {
    mocks.copy.mockReturnValue(new Promise(() => {}));
    mount();
    await openRowMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Create scoring guide" }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole("button", { name: /^More actions/ }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Mechanism rubric" }),
    ).toBeDisabled();
  });
  it("blocks editing and overlapping recovery actions during an explicit reload", async () => {
    const stale = Object.assign(new Error("stale"), {
      isAxiosError: true,
      response: { status: 409, data: { error: { code: "RUBRIC_STALE" } } },
    });
    mocks.write.mockRejectedValue(stale);
    mount();
    await edit();
    fireEvent.change(screen.getByLabelText("Scoring guide name"), {
      target: { value: "Draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save scoring guide" }));
    await screen.findByRole("button", { name: "Reload latest" });
    mocks.get.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Reload latest" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Scoring guide name")).toBeDisabled(),
    );
    expect(
      screen.getByRole("button", { name: "Reload latest" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Keep edits with latest revision" }),
    ).toBeDisabled();
  });
  it("uses destructive confirmation for delete, keeps errors inside the dialog, and renders icons on archived status", async () => {
    mocks.list.mockResolvedValue({
      items: [{ ...rubric, is_active: false }],
      pagination: { total: 1 },
    });
    mocks.remove.mockRejectedValue(new Error("delete failed"));
    mount();
    const archived = await screen.findByText("Archived");
    expect(archived.querySelector("svg")).not.toBeNull();
    await openRowMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm).toHaveAttribute("data-variant", "destructive");
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
  });
  it("does not render an empty list below the error state when loading fails", async () => {
    mocks.list.mockRejectedValue(new Error("offline"));
    mount();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BankSettings } from "@/features/recruiter/question-bank-v2/components/bank-settings";
import { ArchiveDialog } from "@/features/recruiter/question-bank-v2/components/archive-dialog";
import { HistoryTabs } from "@/features/recruiter/question-bank-v2/components/history-tabs";
import { useValueNames } from "@/features/recruiter/question-bank-v2/filters/use-value-names";
import type {
  FieldDescriptor,
  QuestionEvent,
  WorkItem,
} from "@/features/recruiter/question-bank-v2/api/types";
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
  getFields: vi.fn(),
  getEvents: vi.fn(),
  getLinks: vi.fn(),
  getVersions: vi.fn(),
  revertVersion: vi.fn(),
  bulkArchive: vi.fn(),
  replace: vi.fn(),
  params: new URLSearchParams(),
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
  getFields: mocks.getFields,
  getEvents: mocks.getEvents,
  getLinks: mocks.getLinks,
  getVersions: mocks.getVersions,
  revertVersion: mocks.revertVersion,
  bulkArchive: mocks.bulkArchive,
}));
// The settings tabs that are not under test render their own data; keep them out of the way.
vi.mock(
  "@/features/recruiter/question-bank-v2/components/topics-manager",
  () => ({ TopicsManager: () => <div>topics panel</div> }),
);
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.success, error: mocks.error },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  usePathname: () => "/recruiter/question-bank/settings",
  useSearchParams: () => mocks.params,
}));

polyfillSelect();

const sets = () =>
  optionSets({
    archive_reason: [
      option("archive_reason", "outdated", "Outdated"),
      option("archive_reason", "leaked", "Leaked", {
        hidden: true,
        position: 10,
      }),
      option("archive_reason", "policy", "Policy change", {
        system: false,
        position: 20,
        color: "#7c3aed",
      }),
    ],
    difficulty: [
      option("difficulty", "easy", "Easy"),
      option("difficulty", "expert", "Expert", { system: false }),
    ],
    status: [
      option("status", "draft", "Draft"),
      option("status", "in_review", "In review", { system: false }),
    ],
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.params = new URLSearchParams();
  mocks.getOptionSets.mockResolvedValue(sets());
  mocks.getPreferences.mockResolvedValue(prefs());
  mocks.getMyEntitlements.mockResolvedValue([]);
  mocks.getFields.mockResolvedValue([]);
  mocks.getEvents.mockResolvedValue([]);
  mocks.getLinks.mockResolvedValue([]);
  mocks.getVersions.mockResolvedValue([]);
});

describe("BankSettings navigation", () => {
  it("opens on the topics tab and groups the tabs", async () => {
    renderWithProviders(<BankSettings />);
    expect(await screen.findByText("topics panel")).toBeInTheDocument();
    for (const name of [
      "Topics",
      "Labels",
      "Custom fields",
      "Difficulty",
      "Question types",
      "Seniority",
      "New question",
      "List view",
      "Filter fields",
    ]) {
      expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    }
    // Statuses and archive reasons remain outside the menu.
    for (const name of ["Statuses", "Archive reasons"])
      expect(screen.queryByRole("tab", { name })).toBeNull();
    expect(screen.getByRole("tab", { name: "Topics" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    for (const group of [
      "Organise questions",
      "Question values",
      "Your defaults",
    ])
      expect(screen.getAllByText(group).length).toBeGreaterThan(0);
  });

  it("opens the tab named in the URL", async () => {
    mocks.params = new URLSearchParams({ tab: "difficulty" });
    renderWithProviders(<BankSettings />);
    expect(
      await screen.findByRole("heading", { name: "Difficulty levels" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Difficulty" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("falls back to topics for a tab that does not exist", async () => {
    mocks.params = new URLSearchParams({ tab: "nonsense" });
    renderWithProviders(<BankSettings />);
    expect(await screen.findByText("topics panel")).toBeInTheDocument();
  });

  it("puts the chosen tab in the URL so it can be shared and survives a reload", async () => {
    renderWithProviders(<BankSettings />);
    const tab = await screen.findByRole("tab", { name: "Seniority" });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        "/recruiter/question-bank/settings?tab=seniority",
        { scroll: false },
      ),
    );
  });

  it("shows one panel for every value list", async () => {
    for (const [tab, heading] of [
      ["question_type", "Question types"],
      ["seniority", "Seniority levels"],
    ] as const) {
      mocks.params = new URLSearchParams({ tab });
      const { unmount } = renderWithProviders(<BankSettings />);
      expect(
        await screen.findByRole("heading", { name: heading }),
      ).toBeInTheDocument();
      unmount();
    }
  });

  it("opens bank preference tabs from the URL", async () => {
    for (const [tab, heading] of [
      ["new", "Start every new question with"],
      ["view", "How the list opens"],
      ["filters", "Filter fields"],
    ] as const) {
      mocks.params = new URLSearchParams({ tab });
      const { unmount } = renderWithProviders(<BankSettings />);
      expect(
        await screen.findByRole("heading", { name: heading }),
      ).toBeInTheDocument();
      unmount();
    }
  });

  it("an old link to an unmounted tab falls back to topics", async () => {
    for (const tab of ["archive_reason", "status"]) {
      mocks.params = new URLSearchParams({ tab });
      const { unmount } = renderWithProviders(<BankSettings />);
      expect(await screen.findByText("topics panel")).toBeInTheDocument();
      unmount();
    }
  });

  it("is available in Vietnamese", async () => {
    renderWithProviders(<BankSettings />, { locale: "vi" });
    expect(
      await screen.findByRole("tab", { name: "Độ khó" }),
    ).toBeInTheDocument();
  });
});

describe("ArchiveDialog reasons", () => {
  const target = [
    { id: "q1", key: "QB-1", updated_at: "2026-12-02T10:00:00Z" },
  ];

  it("lists the account's reasons, custom ones included and hidden ones left out", async () => {
    renderWithProviders(
      <ArchiveDialog open onOpenChange={() => {}} items={target} />,
    );
    await vi.waitFor(() => expect(mocks.getOptionSets).toHaveBeenCalled());
    fireEvent.keyDown(
      await screen.findByRole("combobox", { name: "Reason (optional)" }),
      { key: "ArrowDown" },
    );
    await screen.findByRole("option", { name: "Outdated" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "No reason",
      "Outdated",
      "Policy change",
    ]);
  });

  it("archives with the chosen custom reason key", async () => {
    mocks.bulkArchive.mockResolvedValue({
      items: [{ id: "q1", outcome: "archived" }],
    });
    renderWithProviders(
      <ArchiveDialog open onOpenChange={() => {}} items={target} />,
    );
    fireEvent.keyDown(
      await screen.findByRole("combobox", { name: "Reason (optional)" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "Policy change" }),
      { key: "Enter" },
    );
    fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
    await waitFor(() => expect(mocks.bulkArchive).toHaveBeenCalledTimes(1));
    expect(mocks.bulkArchive.mock.calls[0][1]).toBe("policy");
  });

  it("archives without a reason by default", async () => {
    mocks.bulkArchive.mockResolvedValue({
      items: [{ id: "q1", outcome: "archived" }],
    });
    renderWithProviders(
      <ArchiveDialog open onOpenChange={() => {}} items={target} />,
    );
    await screen.findByRole("combobox", { name: "Reason (optional)" });
    fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
    await waitFor(() => expect(mocks.bulkArchive).toHaveBeenCalled());
    expect(mocks.bulkArchive.mock.calls[0][1]).toBeUndefined();
  });
});

describe("HistoryTabs", () => {
  const item = {
    id: "q1",
    key: "QB-1",
    updated_at: "2026-12-02T10:00:00Z",
  } as WorkItem;
  const events = (list: Partial<QuestionEvent>[]) =>
    list.map((e, i) => ({
      id: i + 1,
      type: "field_changed",
      field: null,
      old_value: null,
      new_value: null,
      created_at: "2026-12-02T10:00:00Z",
      ...e,
    }));

  it("writes field changes with the names the account configured", async () => {
    mocks.getEvents.mockResolvedValue(
      events([
        { field: "difficulty", old_value: "easy", new_value: "expert" },
        { field: "status_key", old_value: null, new_value: "in_review" },
        { field: "question_type", old_value: null, new_value: "practical" },
      ]),
    );
    renderWithProviders(<HistoryTabs item={item} />);
    expect(
      await screen.findByText(/Difficulty changed: Easy → Expert/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Status changed: Automatic → In review/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Type changed: — → Practical/)).toBeInTheDocument();
  });

  it("names a custom archive reason and survives one that no longer exists", async () => {
    mocks.getEvents.mockResolvedValue(
      events([
        { type: "archived", new_value: { reason: "policy" } },
        { type: "archived", new_value: { reason: "deleted_reason" } },
      ]),
    );
    renderWithProviders(<HistoryTabs item={item} />);
    expect(
      await screen.findByText("Archived (Policy change)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Archived (Deleted reason)")).toBeInTheDocument();
  });

  it("falls back to the raw field name it has no label for", async () => {
    mocks.getEvents.mockResolvedValue(
      events([{ field: "mystery_field", old_value: "a", new_value: "b" }]),
    );
    renderWithProviders(<HistoryTabs item={item} />);
    expect(
      await screen.findByText(/mystery_field changed: a → b/),
    ).toBeInTheDocument();
  });

  it("requires confirmation before reverting to an older version", async () => {
    mocks.getVersions.mockResolvedValue([
      {
        version: 2,
        content: "Current question text",
        expected_answer: null,
        rubric_id: null,
        created_at: "2026-12-02T10:00:00Z",
      },
      {
        version: 1,
        content: "Original question text",
        expected_answer: null,
        rubric_id: null,
        created_at: "2026-12-01T10:00:00Z",
      },
    ]);
    mocks.revertVersion.mockResolvedValue({
      ...item,
      content: "Original question text",
    });

    renderWithProviders(<HistoryTabs item={item} />);
    const versionsTab = screen.getByRole("tab", { name: "Versions" });
    fireEvent.mouseDown(versionsTab);
    fireEvent.click(versionsTab);

    const revertBtn = await screen.findByRole("button", {
      name: "Revert to this",
    });
    fireEvent.click(revertBtn);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Revert to version 1?"),
    ).toBeInTheDocument();
    expect(mocks.revertVersion).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.revertVersion).not.toHaveBeenCalled();

    fireEvent.click(revertBtn);
    const dialog2 = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog2).getByRole("button", { name: "Revert to version" }),
    );
    await waitFor(() =>
      expect(mocks.revertVersion).toHaveBeenCalledWith(
        "q1",
        1,
        "2026-12-02T10:00:00Z",
      ),
    );
  });
});

describe("useValueNames", () => {
  const fields = [
    { key: "difficulty", name: "Difficulty", type: "enum", options: [] },
    { key: "status", name: "Status", type: "enum", options: [] },
    { key: "level", name: "Seniority level", type: "ref" },
    {
      key: "source",
      name: "Source",
      type: "enum",
      options: [{ id: "manual", label: "Manual" }],
    },
  ] as unknown as FieldDescriptor[];

  function Names() {
    const name = useValueNames(fields, [
      "difficulty",
      "status",
      "level",
      "source",
    ]);
    return (
      <ul>
        <li data-testid="d">{name("difficulty", "expert")}</li>
        <li data-testid="s">{name("status", "in_review")}</li>
        <li data-testid="l">{name("level", "lvl-1")}</li>
        <li data-testid="x">{name("source", "manual")}</li>
        <li data-testid="gone">{name("difficulty", "deleted_one")}</li>
      </ul>
    );
  }

  it("shows the account's names, and the raw value for one that no longer exists", async () => {
    mocks.getOptionSets.mockResolvedValue(
      optionSets({
        difficulty: [
          option("difficulty", "expert", "Expert", { system: false }),
        ],
        status: [option("status", "in_review", "In review", { system: false })],
        seniority: [option("seniority", "lvl-1", "Staff", { system: false })],
      }),
    );
    renderWithProviders(<Names />);
    await waitFor(() =>
      expect(screen.getByTestId("d")).toHaveTextContent("Expert"),
    );
    expect(screen.getByTestId("s")).toHaveTextContent("In review");
    expect(screen.getByTestId("l")).toHaveTextContent("Staff");
    expect(screen.getByTestId("x")).toHaveTextContent("Manual");
    expect(screen.getByTestId("gone")).toHaveTextContent("deleted_one");
  });
});

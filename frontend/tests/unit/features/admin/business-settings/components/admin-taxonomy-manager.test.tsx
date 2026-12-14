import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { AdminTaxonomyManager } from "@/features/admin/business-settings/components/admin-taxonomy-manager";
import { AdminClassificationFrameworks } from "@/features/admin/business-settings/components/admin-classification-frameworks";
import type { AppLocale } from "@/lib/i18n/config";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    patch: mocks.patch,
    delete: mocks.delete,
  },
}));

vi.mock("goey-toast", () => ({
  gooeyToast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

const TOPIC_ROOT_ID = "11111111-1111-4111-8111-111111111111";
const TOPIC_CHILD_ID = "22222222-2222-4222-8222-222222222222";
const FW_1_ID = "33333333-3333-4333-8333-333333333333";
const FW_2_ID = "44444444-4444-4444-8444-444444444444";
const CHUNK_1_ID = "55555555-5555-4555-8555-555555555555";

const sampleTopics = [
  {
    id: TOPIC_ROOT_ID,
    parent_id: null,
    name: "Software Engineering",
    slug: "software-engineering",
    path: "software-engineering",
    depth: 1,
    is_custom: false,
    question_count: 12,
  },
  {
    id: TOPIC_CHILD_ID,
    parent_id: TOPIC_ROOT_ID,
    name: "Distributed Systems",
    slug: "distributed-systems",
    path: "software-engineering/distributed-systems",
    depth: 2,
    is_custom: false,
    question_count: 4,
  },
];

const sampleFrameworks = [
  {
    id: FW_1_ID,
    slug: "blooms-taxonomy",
    name: "Bloom's Taxonomy",
    description: "Cognitive difficulty framework.",
    source_url: "https://example.com/blooms",
    raw_content: "## Easy\nRecall",
    is_default: true,
    is_active: true,
    chunk_count: 1,
    chunks: [
      {
        id: CHUNK_1_ID,
        framework_id: FW_1_ID,
        chunk_index: 0,
        section_title: "Easy — Level 1",
        difficulty_hint: "easy",
        content: "Retrieving facts and definitions.",
        keywords: ["define", "recall"],
      },
    ],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
  {
    id: FW_2_ID,
    slug: "webbs-dok",
    name: "Webb's DOK",
    description: "Depth of Knowledge rubric.",
    source_url: "",
    raw_content: "## Hard\nDesign",
    is_default: false,
    is_active: true,
    chunk_count: 2,
    chunks: [],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
];

function mountTaxonomy(locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AdminTaxonomyManager />
    </QueryClientProvider>,
    { locale },
  );
}

function mountFrameworks(locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AdminClassificationFrameworks />
    </QueryClientProvider>,
    { locale },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AdminTaxonomyManager", () => {
  it("shows a retryable error state when loading topics fails", async () => {
    mocks.get
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({
        data: { success: true, data: { topics: sampleTopics } },
      });

    mountTaxonomy();

    expect(
      await screen.findByText("Could not load topics"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Software Engineering")).toBeInTheDocument();
  });

  it("shows an empty state when no topics are configured", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { topics: [] } },
    });

    mountTaxonomy();

    expect(
      await screen.findByText("No topics configured yet"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "New top-level topic name" }),
    ).toBeInTheDocument();
  });

  it("toggles parent topic expansion with a keyboard-operable button", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { topics: sampleTopics } },
    });

    mountTaxonomy();

    const toggleBtn = await screen.findByRole("button", {
      name: "Expand Software Engineering",
    });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Distributed Systems")).toBeNull();

    fireEvent.click(toggleBtn);
    expect(
      screen.getByRole("button", { name: "Collapse Software Engineering" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Distributed Systems")).toBeInTheDocument();
  });

  it("confirms topic deletion in a dialog naming target and child count before deleting", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { topics: sampleTopics } },
    });
    mocks.delete.mockResolvedValue({ data: { success: true } });

    mountTaxonomy();

    const deleteBtn = await screen.findByRole("button", {
      name: "Delete Software Engineering",
    });
    fireEvent.click(deleteBtn);

    // Must NOT delete immediately without confirmation
    expect(mocks.delete).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delete topic?")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Software Engineering.*1 nested subtopic/),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete topic" }),
    );
    await waitFor(() =>
      expect(mocks.delete).toHaveBeenCalledWith(
        `/admin/question-topics/${TOPIC_ROOT_ID}`,
      ),
    );
  });

  it("renders accessible labels on subtopic and inline rename icon buttons", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { topics: sampleTopics } },
    });

    mountTaxonomy();

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Rename Software Engineering",
      }),
    );
    expect(
      screen.getByRole("textbox", { name: "Rename Software Engineering" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("renders in Vietnamese", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { topics: [] } },
    });

    mountTaxonomy("vi");

    expect(
      screen.getByRole("heading", {
        name: "Phân loại câu hỏi & Khung đánh giá AI",
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Chưa có chủ đề nào")).toBeInTheDocument();
  });
});

describe("AdminClassificationFrameworks", () => {
  it("shows a retryable error state when loading frameworks fails", async () => {
    mocks.get.mockRejectedValueOnce(new Error("Boom")).mockResolvedValueOnce({
      data: { success: true, data: { frameworks: sampleFrameworks } },
    });

    mountFrameworks();

    expect(
      await screen.findByText("Could not load classification frameworks"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Bloom's Taxonomy")).toBeInTheDocument();
  });

  it("shows an empty state with an Add framework action when none exist", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { frameworks: [] } },
    });

    mountFrameworks();

    expect(
      await screen.findByText("No classification frameworks yet"),
    ).toBeInTheDocument();
    const emptyRegion = screen.getByRole("status", {
      name: "No classification frameworks yet",
    });
    fireEvent.click(
      within(emptyRegion).getByRole("button", { name: "Add framework" }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("toggles indexed RAG chunks with aria-expanded and confirms framework deletion", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { frameworks: sampleFrameworks } },
    });
    mocks.delete.mockResolvedValue({ data: { success: true } });

    mountFrameworks();

    const inspectBtn = await screen.findByRole("button", {
      name: "Inspect 1 indexed RAG chunks",
    });
    expect(inspectBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(inspectBtn);
    expect(
      screen.getByRole("button", { name: "Hide indexed RAG chunks" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText("Retrieving facts and definitions."),
    ).toBeInTheDocument();

    // Default framework cannot be deleted; non-default asks for confirmation
    expect(
      screen.getByRole("button", { name: "Delete Bloom's Taxonomy" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Delete Webb's DOK" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/Webb's DOK.*2 indexed RAG chunks/),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete framework" }),
    );
    await waitFor(() =>
      expect(mocks.delete).toHaveBeenCalledWith(
        `/admin/classification-frameworks/${FW_2_ID}`,
      ),
    );
  });
});

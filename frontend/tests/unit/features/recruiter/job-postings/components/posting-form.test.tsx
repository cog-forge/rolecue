import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { PostingForm } from "@/features/recruiter/job-postings/components/posting-form";
import {
  emptyPostingValues,
  postingLocks,
  postingValues,
  type JobPosting,
  type PostingValues,
} from "@/features/recruiter/job-postings/schemas/job-posting-schema";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  user: { id: "11111111-1111-4111-8111-111111111111", role: "recruiter" },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/components/avatar-viewer/avatar-viewer", () => ({
  AvatarViewer: () => null,
}));

const jdText = "We build Go services on PostgreSQL for payments. ".repeat(3);
const posting: JobPosting = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Backend Engineer",
  status: "pending",
  reject_reason: null,
  raw_text: jdText,
  has_document: true,
  seniority_level: "senior",
  requirements: [
    { name: "Go", target: "programming_language", type: "required" },
  ],
  location: "Hanoi",
  employment_type: "Full-time",
  salary_min: 1_000,
  salary_max: 2_000,
  salary_currency: "USD",
  interview_duration: null,
  interview_window_hours: 24,
  interview_slot: null,
  required_avatar: { id: "44444444-4444-4444-8444-444444444444", name: "Linh" },
  required_voice: { id: "55555555-5555-4555-8555-555555555555", name: "Ava" },
  refinement_note: "",
  review_submitted: false,
  core_question_count: 0,
  target_question_count: 20,
  created_at: "2026-10-12T08:00:00Z",
};

function mount(edited?: JobPosting, locale: "en" | "vi" = "en") {
  const onSubmit = vi.fn<(values: PostingValues) => void>();
  renderWithIntl(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <PostingForm
        mode={edited ? "edit" : "create"}
        posting={edited}
        defaultValues={edited ? postingValues(edited) : emptyPostingValues}
        locks={
          edited
            ? postingLocks(edited)
            : { textEditable: true, requirementsLocked: false }
        }
        submitting={false}
        submitError={null}
        onSubmit={onSubmit}
      />
    </QueryClientProvider>,
    { locale },
  );
  return onSubmit;
}
const currency = () => screen.getByRole("combobox", { name: "Currency" });
const min = () => screen.getByLabelText<HTMLInputElement>("Minimum salary");
const max = () => screen.getByLabelText<HTMLInputElement>("Maximum salary");
const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
async function pickCurrency(option: string) {
  fireEvent.keyDown(currency(), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

beforeEach(() => {
  if (!HTMLElement.prototype.scrollIntoView)
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({
    data: {
      success: true,
      data: { items: [], pagination: { limit: 100, offset: 0, total: 0 } },
    },
  });
});

describe("PostingForm policy link", () => {
  it.each([
    ["en", "Job Posting Policy", "Postings are reviewed against the"],
    ["vi", "Chính sách đăng tin tuyển dụng", "Tin được duyệt theo"],
  ] as const)(
    "opens the policy in a new tab from the top of the form (%s)",
    (locale, name, sentence) => {
      mount(undefined, locale);
      const link = screen.getByRole("link", { name: new RegExp(name) });
      expect(link).toHaveAttribute("href", "/posting-policy");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.parentElement).toHaveTextContent(sentence);
    },
  );
});

describe("PostingForm salary", () => {
  it("uses USD examples with no currency picker", () => {
    mount();
    expect(screen.queryByRole("combobox", { name: /Currency/i })).toBeNull();
    expect(min()).toHaveAttribute("placeholder", "e.g. 1,000");
    expect(max()).toHaveAttribute("placeholder", "e.g. 2,000");
  });

  it("validates maximum salary is at least minimum", async () => {
    mount();
    type(min(), "5000");
    type(max(), "3000");
    fireEvent.blur(max());
    expect(min()).toHaveValue("5,000");
    expect(
      await screen.findByText(
        "The maximum salary must be at least the minimum.",
      ),
    ).toBeInTheDocument();
  });

  it("accepts a very wide range without a word about it", async () => {
    const onSubmit = mount(posting);
    type(max(), "600000");
    expect(screen.queryByText(/very wide/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      salary_max: "600000",
    });
  });

  it("opens a posting with grouped USD amounts", () => {
    mount(posting);
    expect(min()).toHaveValue("1,000");
    expect(max()).toHaveValue("2,000");
  });

  it("opens an older posting without amounts empty and asks for both on save", async () => {
    const onSubmit = mount({ ...posting, salary_min: null, salary_max: null });
    expect(min()).toHaveValue("");
    expect(max()).toHaveValue("");
    // There is no "negotiable": a save asks for both.
    type(screen.getByLabelText("Title"), "Platform Engineer");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Enter the minimum salary."),
    ).toBeInTheDocument();
    expect(screen.getByText("Enter the maximum salary.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("groups and explains in Vietnamese", () => {
    mount({ ...posting, salary_max: 90_000 }, "vi");
    expect(
      screen.getByRole("group", { name: "Khoảng lương" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Loại tiền" })).toBeNull();
    expect(screen.getByLabelText("Lương tối đa")).toHaveValue("90.000");
    expect(screen.queryByText(/Khoảng lương quá rộng/)).not.toBeInTheDocument();
  });
});

describe("PostingForm typed job description", () => {
  const typedJd = "We hire backend engineers who build Go services. ".repeat(3);

  it("takes pasted text instead of a PDF and keeps it when switching back and forth", async () => {
    mount();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Paste text/ }));
    const box = await screen.findByLabelText<HTMLTextAreaElement>(
      "Job description text",
    );
    type(box, typedJd);
    expect(
      screen.getByText(`${[...typedJd.trim()].length} characters`),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Suggest requirements/ }),
    ).toBeEnabled();

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Upload PDF/ }));
    expect(
      screen.getByRole("button", { name: /Suggest requirements/ }),
    ).toBeDisabled();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Paste text/ }));
    expect(
      (
        await screen.findByLabelText<HTMLTextAreaElement>(
          "Job description text",
        )
      ).value,
    ).toBe(typedJd);
  });

  it("opens a rejected posting without a PDF on its text", async () => {
    mount({ ...posting, status: "rejected", has_document: false });
    expect(screen.getByRole("tab", { name: /Paste text/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      (
        await screen.findByLabelText<HTMLTextAreaElement>(
          "Job description text",
        )
      ).value,
    ).toBe(jdText);
  });
});

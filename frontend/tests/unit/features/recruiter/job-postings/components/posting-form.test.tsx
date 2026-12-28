import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import { mockStoragePut, uploadTicket } from "@tests/helpers/storage-upload";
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
  salary_min: 20_000_000,
  salary_max: 30_000_000,
  salary_currency: "VND",
  interview_duration: null,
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
const wide = /This range is very wide/;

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
  it("starts in USD, with examples that fit the currency", async () => {
    mount();
    expect(currency()).toHaveTextContent("USD");
    expect(min()).toHaveAttribute("placeholder", "e.g. 1,000");
    expect(max()).toHaveAttribute("placeholder", "e.g. 2,000");
    await pickCurrency("VND");
    expect(min()).toHaveAttribute("placeholder", "e.g. 20,000,000");
    expect(max()).toHaveAttribute("placeholder", "e.g. 30,000,000");
  });

  it("clears both amounts when the currency changes, and their errors", async () => {
    mount();
    type(min(), "20000000");
    type(max(), "3000");
    fireEvent.blur(max());
    expect(min()).toHaveValue("20,000,000");
    expect(
      await screen.findByText(
        "The maximum salary must be at least the minimum.",
      ),
    ).toBeInTheDocument();

    await pickCurrency("VND");
    expect(currency()).toHaveTextContent("VND");
    expect(min()).toHaveValue("");
    expect(max()).toHaveValue("");
    expect(
      screen.queryByText("The maximum salary must be at least the minimum."),
    ).not.toBeInTheDocument();
  });

  it("keeps the amounts when the same currency is chosen again", async () => {
    mount();
    type(min(), "1000");
    await pickCurrency("USD");
    expect(min()).toHaveValue("1,000");
  });

  it("points out a range wider than three times its minimum without refusing it", async () => {
    const onSubmit = mount(posting);
    expect(screen.queryByText(wide)).not.toBeInTheDocument();
    type(max(), "60000000");
    expect(screen.queryByText(wide)).not.toBeInTheDocument();
    type(max(), "60000001");
    expect(screen.getByText(wide)).toBeInTheDocument();
    expect(max()).toHaveAccessibleDescription(wide);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      salary_min: "20000000",
      salary_max: "60000001",
      salary_currency: "VND",
    });
  });

  it("does not judge a range that is not complete", () => {
    mount();
    type(max(), "5000");
    expect(screen.queryByText(wide)).not.toBeInTheDocument();
    type(min(), "1000");
    expect(screen.getByText(wide)).toBeInTheDocument();
    type(min(), "10tr");
    expect(screen.queryByText(wide)).not.toBeInTheDocument();
  });

  it("opens a posting with its own currency and grouped amounts", () => {
    mount(posting);
    expect(currency()).toHaveTextContent("VND");
    expect(min()).toHaveValue("20,000,000");
    expect(max()).toHaveValue("30,000,000");
  });

  it("opens an older posting without amounts empty, in its stored currency", async () => {
    const onSubmit = mount({ ...posting, salary_min: null, salary_max: null });
    expect(currency()).toHaveTextContent("VND");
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
    mount({ ...posting, salary_max: 90_000_000 }, "vi");
    expect(
      screen.getByRole("group", { name: "Khoảng lương" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Loại tiền" })).toBeEnabled();
    expect(screen.getByLabelText("Lương tối đa")).toHaveValue("90.000.000");
    expect(screen.getByText(/Khoảng lương quá rộng/)).toBeInTheDocument();
  });
});

describe("PostingForm contact warning", () => {
  const title = "This posting may contain contact details";
  const documentId = "66666666-6666-4666-8666-666666666666";
  function answerUpload(contact_details?: string[]) {
    mocks.post.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith("/document-uploads")
          ? uploadTicket()
          : {
              data: {
                success: true,
                data: {
                  document_id: documentId,
                  raw_text: jdText,
                  contact_details,
                },
              },
            },
      ),
    );
  }
  function pickFile(name: string) {
    const input = document.getElementById("posting-pdf");
    if (!input) throw new Error("PDF input not found");
    fireEvent.change(input, {
      target: {
        files: [new File(["%PDF"], name, { type: "application/pdf" })],
      },
    });
    return screen.findByText(name);
  }
  const warning = async () =>
    (await screen.findByRole("heading", { name: title })).parentElement!;

  beforeEach(() => {
    mockStoragePut();
  });

  it.each([
    ["a new posting", undefined],
    ["a rejected posting", { ...posting, status: "rejected" as const }],
  ])(
    "warns as soon as the JD is read, while it can be replaced, on %s",
    async (_, edited) => {
      mount(edited);
      answerUpload(["hr@acme.example", "Zalo 0912 345 678"]);
      await pickFile("jd.pdf");
      const notice = await warning();
      expect(
        within(notice)
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(["hr@acme.example", "Zalo 0912 345 678"]);
      const rule = within(notice).getByRole("link", { name: /Rule JP-10/ });
      expect(rule).toHaveAttribute("href", "/posting-policy#jp-10");
      expect(rule).toHaveAttribute("target", "_blank");
      expect(notice).toHaveTextContent(/choose the corrected file here/);
      expect(notice).toHaveTextContent(/only a warning and it can be wrong/);

      // The next file replaces the list, and a clean one removes the warning.
      answerUpload(["0987 654 321"]);
      await pickFile("jd-2.pdf");
      expect(await screen.findByText("0987 654 321")).toBeInTheDocument();
      expect(screen.queryByText("hr@acme.example")).not.toBeInTheDocument();
      answerUpload([]);
      await pickFile("jd-3.pdf");
      await waitFor(() =>
        expect(screen.queryByText(title)).not.toBeInTheDocument(),
      );
    },
  );

  it("keeps the warning when the next upload fails, because the old file stays", async () => {
    mount();
    answerUpload(["hr@acme.example"]);
    await pickFile("jd.pdf");
    await warning();
    mocks.post.mockRejectedValue(new Error("offline"));
    await pickFile("jd-2.pdf");
    expect(
      await screen.findByRole("button", { name: "Retry jd-2.pdf" }),
    ).toBeInTheDocument();
    expect(screen.getByText("hr@acme.example")).toBeInTheDocument();
  });

  it("shows nothing when the API sends no list", async () => {
    mount();
    answerUpload();
    await pickFile("jd.pdf");
    await screen.findByLabelText("Text read from the PDF");
    expect(screen.queryByText(title)).not.toBeInTheDocument();
  });

  it("does not block saving", async () => {
    const onSubmit = mount({ ...posting, status: "rejected" });
    answerUpload(["hr@acme.example"]);
    await pickFile("jd.pdf");
    await warning();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].document_id).toBe(documentId);
  });

  it("reads naturally in Vietnamese", async () => {
    mount(undefined, "vi");
    answerUpload(["hr@acme.example"]);
    await pickFile("jd.pdf");
    const notice = (
      await screen.findByRole("heading", {
        name: "Tin có thể chứa thông tin liên hệ",
      })
    ).parentElement!;
    expect(notice).toHaveTextContent(
      "Quy tắc JP-10 (mở trong tab mới) không cho phép ghi thông tin liên hệ trong tin và JD.",
    );
    expect(notice).toHaveTextContent("Đây chỉ là cảnh báo và có thể sai.");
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

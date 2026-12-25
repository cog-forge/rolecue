import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { choosePlace } from "@tests/helpers/choose-place";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { JobPostingDetail } from "@/features/recruiter/job-postings/components/job-posting-detail";
import { postingPolicy } from "@/lib/posting-policy/posting-policy";
import { mockStoragePut, uploadTicket } from "@tests/helpers/storage-upload";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  check: vi.fn(),
  impact: vi.fn(),
  patch: vi.fn(),
  toast: vi.fn(),
  warn: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Rec",
    email: "rec@example.com",
    role: "recruiter" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: mocks.get,
    // The AI checks before a save have their own mocks, so the others count only the requests of the form.
    post: (path: string, ...rest: unknown[]) =>
      (path === "/job-postings/check-draft"
        ? mocks.check
        : path.endsWith("/question-impact")
          ? mocks.impact
          : mocks.post)(path, ...rest),
    patch: mocks.patch,
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.toast, warning: mocks.warn },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () =>
    "/recruiter/job-postings/33333333-3333-4333-8333-333333333333",
}));

const postingId = "33333333-3333-4333-8333-333333333333";
const avatarId = "44444444-4444-4444-8444-444444444444";
const voiceId = "55555555-5555-4555-8555-555555555555";
const oldVoiceId = "66666666-6666-4666-8666-666666666666";
const envelope = <T,>(data: T) => ({ data: { success: true, data } });
const pageOf = <T,>(items: T[]) =>
  envelope({
    items,
    pagination: { limit: 100, offset: 0, total: items.length },
  });
const base = {
  id: postingId,
  title: "Backend Engineer",
  status: "pending",
  reject_reason: null as string | null,
  reject_rule_ids: [] as string[],
  raw_text: "We build Go services on PostgreSQL for payments. ".repeat(3),
  has_document: true,
  seniority_level: "senior",
  requirements: [
    { name: "Go", target: "programming_language", type: "required" },
  ],
  location: "Hanoi",
  employment_type: "Full-time" as string | null,
  salary_min: 1000,
  salary_max: 5000,
  salary_currency: "USD",
  interview_duration: 45,
  target_question_count: 20,
  interview_slot: null as number | null,
  required_avatar: { id: avatarId, name: "Linh" },
  required_voice: { id: voiceId, name: "Ava" },
  refinement_note: "",
  // A submitted posting with a ready bank, so its requirements are locked while pending.
  review_submitted: true,
  review_withdrawn_at: null as string | null,
  core_question_count: 8,
  created_at: "2026-10-12T08:00:00Z",
};
type Posting = typeof base;
const pdfUrl = "https://storage.example.com/role-cue/jd?X-Amz-Signature=abc";
const newDocumentId = "77777777-7777-4777-8777-777777777777";
function failure(
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message, details } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}
const applicationRow = {
  id: "88888888-8888-4888-8888-888888888888",
  job_posting_id: postingId,
  job_posting_title: "Backend Engineer",
  status: "pending",
  submitted_at: "2026-10-20T08:00:00Z",
  candidate: {
    id: "99999999-9999-4999-8999-999999999999",
    name: "Linh Tran",
    email: "linh@example.com",
    image: null,
  },
  interview_eligible: false,
  interview_deadline: null,
  reject_reason: null,
  updated_at: "2026-10-20T08:00:00Z",
};
const capacityState = (over: Record<string, unknown> = {}) => ({
  interview_slot: 5,
  funded: true,
  price_per_slot: 1,
  cv_approvals: 2,
  consumed: 1,
  available_to_approve: 3,
  refundable: 4,
  posting_status: "open",
  refunded: null,
  ...over,
});
function serve(
  posting: Posting | Error,
  capacity: ReturnType<typeof capacityState> | null = null,
  extra?: {
    bank?: Record<string, unknown>;
    weights?: Record<string, unknown>;
  },
) {
  mocks.get.mockImplementation((path: string, config?: { params?: object }) => {
    if (path === `/job-postings/${postingId}/questions`)
      return extra?.bank
        ? Promise.resolve(envelope(extra.bank))
        : Promise.reject(failure(500, "INTERNAL_ERROR", "no bank mock"));
    if (path === `/job-postings/${postingId}/evaluation-weights`)
      return extra?.weights
        ? Promise.resolve(envelope(extra.weights))
        : Promise.reject(failure(500, "INTERNAL_ERROR", "no weights mock"));
    if (path === `/job-postings/${postingId}/interview-capacity`)
      return capacity
        ? Promise.resolve(envelope(capacity))
        : Promise.reject(failure(500, "INTERNAL_ERROR", "boom"));
    if (path === "/voices")
      return Promise.resolve(pageOf([{ id: voiceId, name: "Ava" }]));
    if (path === "/inventory/avatars")
      return Promise.resolve(
        pageOf([
          {
            id: avatarId,
            name: "Linh",
            personality: "Calm",
            created_at: "2026-10-01T00:00:00Z",
            updated_at: "2026-10-01T00:00:00Z",
          },
        ]),
      );
    if (path === `/job-postings/${postingId}/applications`)
      // Three applications in all, one of them awaiting a decision.
      return Promise.resolve(
        envelope({
          items: [applicationRow],
          pagination: {
            limit: 20,
            offset: 0,
            total:
              (config?.params as { status?: string } | undefined)?.status ===
              "pending"
                ? 1
                : 3,
          },
        }),
      );
    if (path === `/job-postings/${postingId}/document`)
      return Promise.resolve(
        envelope({ url: pdfUrl, expires_at: "2026-10-17T08:05:00Z" }),
      );
    return posting instanceof Error
      ? Promise.reject(posting)
      : Promise.resolve(envelope(posting));
  });
}
function mount(locale: "en" | "vi" = "en") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  client.setQueryData(["auth", "me"], mocks.user);
  renderWithIntl(
    <QueryClientProvider client={client}>
      <JobPostingDetail postingId={postingId} />
    </QueryClientProvider>,
    { locale },
  );
  return client;
}

beforeEach(() => {
  if (!HTMLElement.prototype.scrollIntoView)
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.check.mockReset().mockResolvedValue(envelope({ issues: [] }));
  mocks.impact.mockReset().mockResolvedValue(
    envelope({
      changes: [{ kind: "technology", before: "Go", after: "Golang" }],
      outdated_question_ids: [],
    }),
  );
  mocks.patch.mockReset();
});
afterEach(async () => {
  cleanup();
  await waitFor(() =>
    expect(
      (window.history.state as Record<string, unknown> | null)?.[
        "__rolecueUnsavedChanges"
      ],
    ).toBeFalsy(),
  );
});

// Answers the confirmation that a save with consequences asks for.
async function confirm(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
}

async function deleteAllQuestions() {
  fireEvent.click(
    await screen.findByRole("radio", {
      name: /delete all and create a new set/i,
    }),
  );
  await confirm("Save and delete all 8 questions");
}

describe("JobPostingDetail", () => {
  it("keeps a legacy employment type selectable until the recruiter changes it", async () => {
    serve({ ...base, employment_type: "Weekend shifts" });
    mocks.patch.mockResolvedValue(
      envelope({ ...base, employment_type: "Part-time" }),
    );
    mount();
    const type = await screen.findByRole("combobox", {
      name: "Employment type",
    });
    expect(type).toHaveTextContent("Weekend shifts");
    fireEvent.keyDown(type, { key: "Enter" });
    expect(
      await screen.findByRole("option", { name: "Weekend shifts" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Part-time" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    await confirm("Continue & withdraw");
    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith(`/job-postings/${postingId}`, {
        employment_type: "Part-time",
      }),
    );
  });

  it("edits a pending posting and sends only the changed fields", async () => {
    serve(base);
    mocks.patch.mockResolvedValue(envelope({ ...base, location: "Đà Nẵng" }));
    mount();
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Backend Engineer",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("In review")).toBeInTheDocument();
    // The PDF is locked while pending: it can be opened, not replaced.
    expect(
      await screen.findByRole("link", { name: /open the pdf/i }),
    ).toHaveAttribute("href", pdfUrl);
    expect(
      screen.queryByRole("button", { name: /replace the pdf/i }),
    ).not.toBeInTheDocument();
    const save = screen.getByRole("button", {
      name: /Save changes|Confirm & generate questions/,
    });
    expect(save).toBeDisabled();

    await choosePlace("Đà Nẵng");
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    // The posting is in review: saving withdraws it, so the Recruiter confirms first.
    expect(
      await screen.findByRole("dialog", {
        name: "Withdraw from admin review?",
      }),
    ).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
    await confirm("Continue & withdraw");
    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith(`/job-postings/${postingId}`, {
        location: "Đà Nẵng",
      }),
    );
    // The AI looked at the new location first, before anything was saved.
    expect(mocks.check).toHaveBeenCalledTimes(1);
    expect(mocks.check.mock.calls[0]?.[1]).toMatchObject({
      location: "Đà Nẵng",
      raw_text: base.raw_text,
    });
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith("Changes saved"),
    );
    expect(await screen.findByLabelText("Location")).toHaveTextContent(
      "Đà Nẵng",
    );
  });

  it("does not ask the AI about a change it has nothing to say about", async () => {
    const draft = { ...base, review_submitted: false, core_question_count: 0 };
    serve(draft);
    mocks.patch.mockResolvedValue(
      envelope({ ...draft, interview_duration: 30 }),
    );
    mount();
    fireEvent.change(await screen.findByLabelText(/Interview time limit/), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() => expect(mocks.patch).toHaveBeenCalled());
    expect(mocks.check).not.toHaveBeenCalled();
  });

  it("locks seniority and requirements while the pending posting has a question bank", async () => {
    serve(base);
    mount();
    expect(
      await screen.findByText(
        /seniority, requirements and refinement note are locked/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open interview questions" }),
    ).toHaveAttribute("href", `/recruiter/job-postings/${postingId}/questions`);
    expect(
      screen.queryByRole("button", { name: "Add requirement" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Suggest requirements" }),
    ).not.toBeInTheDocument();
  });

  it("sends a corrected rejected posting for review from its question bank", async () => {
    serve({
      ...base,
      status: "rejected",
      reject_reason: "Add the salary range.",
      core_question_count: 3,
    });
    mount();
    expect(
      await screen.findByText("“Add the salary range.”"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/the 3 questions it has may no longer fit/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /replace the pdf/i }),
    ).toBeEnabled();
    // Submission happens next to the questions, so there is one place to send it from.
    expect(
      screen.getByRole("link", { name: "interview questions" }),
    ).toHaveAttribute("href", `/recruiter/job-postings/${postingId}/questions`);
    expect(
      screen.queryByRole("button", { name: /review again/i }),
    ).not.toBeInTheDocument();
  });

  it.each([
    [
      "en",
      "An administrator asked for changes",
      "Rules this posting does not meet yet",
      "Clear salary, location and job type (opens in a new tab)",
      /then resubmit it from its/,
    ],
    [
      "vi",
      "Quản trị viên yêu cầu chỉnh sửa",
      "Quy tắc tin này chưa đáp ứng",
      "Lương, địa điểm, loại hình rõ ràng (mở trong tab mới)",
      /rồi gửi lại từ/,
    ],
  ] as const)(
    "lists the rules a rejection cites, with the next step, in %s",
    async (locale, title, label, rule, next) => {
      serve({
        ...base,
        status: "rejected",
        reject_reason: "The salary is not in the JD.",
        reject_rule_ids: ["JP-08", "JP-10"],
      });
      mount(locale);

      const notice = (await screen.findByRole("heading", { name: title }))
        .parentElement!;
      expect(notice).toHaveTextContent("The salary is not in the JD.");
      const rules = within(notice).getByRole("list", { name: label });
      expect(within(rules).getAllByRole("listitem")).toHaveLength(2);
      expect(within(rules).getByRole("link", { name: rule })).toHaveAttribute(
        "href",
        "/posting-policy#jp-08",
      );
      expect(notice).toHaveTextContent(next);
    },
  );

  it.each([[[]], [undefined]])(
    "shows only the reason when the rejection cites no rule (%s)",
    async (ruleIds) => {
      serve({
        ...base,
        status: "rejected",
        reject_reason: "Vague.",
        reject_rule_ids: ruleIds as unknown as string[],
      });
      mount();

      const notice = (
        await screen.findByRole("heading", {
          name: "An administrator asked for changes",
        })
      ).parentElement!;
      expect(notice).toHaveTextContent("Vague.");
      expect(within(notice).queryByRole("list")).not.toBeInTheDocument();
      expect(notice).not.toHaveTextContent("Rules this posting");
    },
  );

  it("saves changed requirements, generates the bank and opens it", async () => {
    const rejected = { ...base, status: "rejected", reject_reason: "Vague." };
    serve(rejected);
    const saved = {
      ...rejected,
      requirements: [
        { name: "Golang", target: "programming_language", type: "required" },
      ],
      core_question_count: 0,
    };
    mocks.patch.mockResolvedValue(envelope(saved));
    mount();
    fireEvent.change(await screen.findByLabelText("Requirement 1"), {
      target: { value: "Golang" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await deleteAllQuestions();
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        `/recruiter/job-postings/${postingId}/questions`,
      ),
    );
    expect(mocks.post).not.toHaveBeenCalledWith(
      `/job-postings/${postingId}/questions/generate`,
    );
    expect(mocks.toast).toHaveBeenCalledWith("Changes saved");
  });

  describe("when an edit of a rejected posting touches what its questions were written from", () => {
    const rejected = { ...base, status: "rejected", reject_reason: "Vague." };
    const stale = [
      "a1111111-1111-4111-8111-111111111111",
      "a2222222-2222-4222-8222-222222222222",
    ];
    const question = (id: string, content: string) => ({
      id,
      content,
      grading_incomplete: false,
    });
    const bank = {
      questions: [
        question(stale[0], "How do goroutines leak?"),
        question(stale[1], "When do you use sync.Pool?"),
        question(
          "a3333333-3333-4333-8333-333333333333",
          "Tell me about a hard incident.",
        ),
      ],
      grading_ready: true,
      grading_incomplete_count: 0,
      posting_status: "rejected",
      editable: true,
      max_question_length: 1000,
      generation_size: 8,
      review_submitted: false,
    };
    const edit = async (locale: "en" | "vi" = "en") => {
      mocks.patch.mockResolvedValue(envelope(rejected));
      mount(locale);
      fireEvent.change(
        await screen.findByLabelText(
          locale === "vi" ? "Yêu cầu 1" : "Requirement 1",
        ),
        { target: { value: "Java" } },
      );
      fireEvent.click(
        screen.getByRole("checkbox", {
          name:
            locale === "vi"
              ? /đã xem lại các yêu cầu/i
              : /i reviewed these requirements/i,
        }),
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: locale === "vi" ? "Lưu thay đổi" : "Save changes",
        }),
      );
    };
    const sent = () => mocks.patch.mock.calls[0][1];

    it("keeps questions that still fit without asking", async () => {
      serve(rejected);
      mocks.impact.mockResolvedValue(
        envelope({ changes: [], outdated_question_ids: [] }),
      );
      await edit();
      await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
      expect(sent()).toMatchObject({ keep_questions: true });
      expect(sent()).not.toHaveProperty("remove_question_ids");
      await waitFor(() =>
        expect(mocks.toast).toHaveBeenCalledWith("Changes saved", {
          description: "The 8 questions still fit, so they were kept.",
        }),
      );
      expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
      expect(mocks.replace).not.toHaveBeenCalled();
    });

    it("sends the edit and the language to the comparison", async () => {
      serve(rejected);
      await edit("vi");
      await screen.findByText("Thay đổi này ảnh hưởng đến câu hỏi phỏng vấn");
      const [path, body, config] = mocks.impact.mock.calls[0];
      expect(path).toBe(`/job-postings/${postingId}/question-impact`);
      expect(body.requirements).toEqual([
        expect.objectContaining({ name: "Java" }),
      ]);
      expect(config.params).toEqual({ language: "vi" });
      expect(mocks.patch).not.toHaveBeenCalled();
    });

    it("shows what changed, suggests dropping only the questions that no longer fit, and opens the questions", async () => {
      serve(rejected, null, { bank });
      mocks.impact.mockResolvedValue(
        envelope({
          changes: [
            {
              kind: "technology",
              before: "Go",
              after: "Java",
              reason: "The main language is now Java.",
            },
            { kind: "seniority_level", before: "senior", after: "junior" },
          ],
          outdated_question_ids: stale,
        }),
      );
      await edit();
      const dialog = await screen.findByRole("dialog", {
        name: "Your changes affect the interview questions",
      });
      expect(
        await within(dialog).findByText("How do goroutines leak?"),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByText("Tell me about a hard incident."),
      ).not.toBeInTheDocument();
      expect(dialog).toHaveTextContent("The main language is now Java.");
      expect(dialog).not.toHaveTextContent("seniority_level");
      const suggested = within(dialog).getByRole("radio", {
        name: /delete the 2 questions that no longer fit.*AI suggests/i,
      });
      expect(suggested).toBeChecked();
      expect(mocks.patch).not.toHaveBeenCalled();
      await confirm("Save and delete 2 questions");
      await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
      expect(sent()).toMatchObject({
        keep_questions: true,
        remove_question_ids: stale,
      });
      await waitFor(() =>
        expect(mocks.replace).toHaveBeenCalledWith(
          `/recruiter/job-postings/${postingId}/questions`,
        ),
      );
    });

    it("lets the Recruiter keep every question against the suggestion", async () => {
      serve(rejected, null, { bank });
      mocks.impact.mockResolvedValue(
        envelope({ changes: [], outdated_question_ids: stale }),
      );
      await edit();
      fireEvent.click(
        await screen.findByRole("radio", { name: /keep all 8 questions/i }),
      );
      await confirm("Save and keep the questions");
      await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
      expect(sent()).toMatchObject({ keep_questions: true });
      expect(sent()).not.toHaveProperty("remove_question_ids");
      expect(mocks.replace).not.toHaveBeenCalled();
    });

    it("suggests a new set when no question fits any more", async () => {
      serve({ ...rejected, core_question_count: 2 }, null, { bank });
      mocks.impact.mockResolvedValue(
        envelope({
          changes: [
            { kind: "profession", before: "Developer", after: "Designer" },
          ],
          outdated_question_ids: stale,
        }),
      );
      await edit();
      expect(
        await screen.findByRole("radio", {
          name: /delete all and create a new set.*AI suggests/i,
        }),
      ).toBeChecked();
      expect(screen.getAllByRole("radio")).toHaveLength(2);
      await confirm("Save and delete all 2 questions");
      await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
      expect(sent()).not.toHaveProperty("keep_questions");
    });

    it("asks without a suggestion when AI gives no answer, and deletes nothing by default", async () => {
      serve(rejected);
      mocks.impact.mockRejectedValue(
        failure(503, "DRAFT_CHECK_UNAVAILABLE", "try later"),
      );
      await edit();
      expect(
        await screen.findByText(/AI could not compare the two versions/),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("radio", { name: /keep all 8 questions/i }),
      ).toBeChecked();
      expect(screen.queryByText("AI suggests")).not.toBeInTheDocument();
      await confirm("Save and keep the questions");
      await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1));
      expect(sent()).toMatchObject({ keep_questions: true });
    });

    it("can be left while AI is reading, and saves nothing", async () => {
      serve(rejected);
      let answer: (value: unknown) => void = () => {};
      mocks.impact.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await edit();
      await screen.findByRole("dialog", {
        name: "AI is checking your questions…",
      });
      await confirm("Go back and edit");
      expect(mocks.impact.mock.calls[0][2].signal.aborted).toBe(true);
      await act(async () =>
        answer(envelope({ changes: [], outdated_question_ids: [] })),
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(mocks.patch).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Requirement 1")).toHaveValue("Java");
    });
  });

  it("warns about an unrecognised skill after a save, keeps the notice and never blocks", async () => {
    const rejected = { ...base, status: "rejected", reject_reason: "Vague." };
    serve(rejected);
    const saved = {
      ...rejected,
      requirements: [
        { name: "Go", target: "programming_language", type: "required" },
        { name: "ChiBao", target: "technology", type: "required" },
      ],
      core_question_count: 0,
      input_warnings: { unrecognized_requirements: ["ChiBao"] },
    };
    mocks.patch.mockResolvedValue(envelope(saved));
    const client = mount();
    expect(
      screen.queryByText("Some requirements may not be real skills"),
    ).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", { name: /add requirement/i }),
    );
    fireEvent.change(await screen.findByLabelText("Requirement 2"), {
      target: { value: "ChiBao" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await deleteAllQuestions();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    expect(mocks.warn).toHaveBeenCalledWith(
      "Saved, but check these skills",
      expect.anything(),
    );
    expect(
      await screen.findByText("Some requirements may not be real skills"),
    ).toBeInTheDocument();
    expect(screen.getByText("ChiBao", { selector: "li" })).toBeInTheDocument();
    // The cached posting carries no warnings, so a later read cannot repeat them.
    expect(
      (
        client.getQueryData([
          "recruiter-job-postings",
          mocks.user.id,
          "detail",
          postingId,
        ]) as { input_warnings?: unknown }
      ).input_warnings,
    ).toBeUndefined();
  });

  it("highlights the requirement the server refused when saving an edit", async () => {
    const rejected = { ...base, status: "rejected", reject_reason: "Vague." };
    serve(rejected);
    mocks.patch.mockRejectedValue(
      failure(400, "JOB_POSTING_INPUT_INVALID", "rewrite it", {
        field: "requirements",
        index: 0,
        reason: "injection",
      }),
    );
    mount();
    fireEvent.change(await screen.findByLabelText("Requirement 1"), {
      target: { value: "Golang" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await deleteAllQuestions();
    expect(
      await screen.findByText(
        "This reads like an instruction to the AI, not a requirement. Rewrite it as a skill or topic.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Requirement 1")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("links a pending posting with no questions directly to Interview Questions without auto-generating", async () => {
    const empty = {
      ...base,
      review_submitted: false,
      core_question_count: 0,
    };
    serve(empty);
    mount();
    const link = await screen.findByRole("link", { name: "Set up questions" });
    expect(link).toHaveAttribute(
      "href",
      `/recruiter/job-postings/${postingId}/questions`,
    );
    expect(mocks.post).not.toHaveBeenCalledWith(
      `/job-postings/${postingId}/questions/generate`,
    );
  });

  it("replaces the PDF of a rejected posting and sends only the new document", async () => {
    serve({ ...base, status: "rejected", reject_reason: "Wrong JD." });
    const corrected = "We run Kafka and Go services for payments. ".repeat(3);
    mockStoragePut();
    mocks.post.mockImplementation(async (path: string) =>
      path === "/job-postings/document-uploads"
        ? uploadTicket()
        : envelope({ document_id: newDocumentId, raw_text: corrected }),
    );
    mocks.patch.mockResolvedValue(
      envelope({ ...base, status: "rejected", raw_text: corrected }),
    );
    mount();
    await screen.findByRole("button", { name: /replace the pdf/i });
    const input = document.getElementById("posting-pdf");
    if (!input) throw new Error("PDF input not found");
    fireEvent.change(input, {
      target: {
        files: [new File(["%PDF"], "fixed.pdf", { type: "application/pdf" })],
      },
    });
    expect(await screen.findByText("fixed.pdf")).toBeInTheDocument();
    expect(screen.getByLabelText("Text read from the PDF")).toHaveTextContent(
      corrected.trim(),
    );
    // The old PDF's link goes away once a new one is chosen.
    expect(
      screen.queryByRole("link", { name: /open the pdf/i }),
    ).not.toBeInTheDocument();
    // A new JD alone still needs the requirements confirmed against it.
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    expect(
      await screen.findByText(
        "Confirm that you reviewed the requirements before submitting.",
      ),
    ).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    await deleteAllQuestions();
    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith(`/job-postings/${postingId}`, {
        document_id: newDocumentId,
      }),
    );
  });

  it("keeps the contact warning until a new JD is saved, and says what to do in each state", async () => {
    const warningsKey = [
      "recruiter-job-postings",
      mocks.user.id,
      "input-warnings",
      postingId,
    ];
    const title = "This posting may contain contact details";
    serve({ ...base, review_submitted: false, core_question_count: 0 });
    mocks.patch.mockImplementation((_: string, patch: object) =>
      Promise.resolve(
        envelope({
          ...base,
          review_submitted: false,
          core_question_count: 0,
          ...patch,
        }),
      ),
    );
    const client = mount();
    await screen.findByRole("heading", { level: 1, name: "Backend Engineer" });
    expect(screen.queryByText(title)).toBeNull();
    act(() =>
      client.setQueryData(warningsKey, {
        requirements: [],
        contacts: ["hr@acme.example"],
      }),
    );
    const notice = (await screen.findByRole("heading", { name: title }))
      .parentElement!;
    expect(
      within(notice).getByText("hr@acme.example", { selector: "li" }),
    ).toBeInTheDocument();
    // The JD of a posting that was never rejected is locked.
    expect(notice).toHaveTextContent(/can't be replaced right now/);
    expect(notice).toHaveTextContent(/only a warning and it can be wrong/);

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Platform Engineer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith("Changes saved"),
    );
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();

    // A rejected posting takes a new file.
    act(() =>
      client.setQueryData(
        ["recruiter-job-postings", mocks.user.id, "detail", postingId],
        { ...base, status: "rejected", core_question_count: 0 },
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: title }).parentElement,
      ).toHaveTextContent(/upload it again before submitting/),
    );
  });

  it("clears the confirmation when a requirement is edited after ticking", async () => {
    serve({ ...base, status: "rejected", reject_reason: "Too vague." });
    mount();
    fireEvent.change(await screen.findByLabelText("Requirement 1"), {
      target: { value: "Golang" },
    });
    const confirm = () =>
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i });
    fireEvent.click(confirm());
    expect(confirm()).toBeChecked();
    fireEvent.change(screen.getByLabelText("Requirement 1"), {
      target: { value: "Rust" },
    });
    await waitFor(() => expect(confirm()).not.toBeChecked());
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    expect(
      await screen.findByText(
        "Confirm that you reviewed the requirements before submitting.",
      ),
    ).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it("asks for confirmation again when requirements change", async () => {
    serve({ ...base, status: "rejected", reject_reason: "Too vague." });
    mocks.patch.mockResolvedValue(envelope({ ...base, status: "rejected" }));
    mount();
    fireEvent.change(await screen.findByLabelText("Requirement 1"), {
      target: { value: "Golang" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    expect(
      await screen.findByText(
        "Confirm that you reviewed the requirements before submitting.",
      ),
    ).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it("refreshes when the server says the posting changed", async () => {
    serve(base);
    mocks.patch.mockRejectedValue(
      failure(
        409,
        "JOB_POSTING_NOT_EDITABLE",
        "only a pending or rejected job posting can be edited",
      ),
    );
    mount();
    await choosePlace("Huế");
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    await confirm("Continue & withdraw");
    expect(
      await screen.findByText(
        "This posting can't be edited right now. We refreshed it for you.",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        mocks.get.mock.calls.filter(([p]) => p === `/job-postings/${postingId}`)
          .length,
      ).toBeGreaterThan(1),
    );
  });

  it("tells the Recruiter to fund an approved posting to open intake", async () => {
    serve({ ...base, status: "open", interview_slot: null });
    mount();
    expect(
      await screen.findByText(
        /Fund interview slots to open intake to candidates/i,
      ),
    ).toBeInTheDocument();
  });

  it("does not repeat the funding prompt once the posting is funded", async () => {
    serve({ ...base, status: "open", interview_slot: 5 });
    mount();
    await screen.findByRole("heading", { level: 1, name: "Backend Engineer" });
    expect(
      screen.queryByText(/Approved, so the posting can no longer be edited/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Review applications" }),
    ).not.toBeInTheDocument();
  });

  it("shows an approved posting read-only", async () => {
    serve({ ...base, status: "open" });
    mount();
    expect(
      await screen.findByText(
        /Approved, so the posting can no longer be edited/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("45 minutes")).toBeInTheDocument();
    expect(screen.getByText("1,000 – 5,000 USD")).toBeInTheDocument();
  });

  it.each([
    [null, null, "Not set"],
    [20_000_000, null, "From 20,000,000 VND"],
    [null, 30_000_000, "Up to 30,000,000 VND"],
  ])(
    "shows an older posting's salary of %s to %s as %s",
    async (salary_min, salary_max, expected) => {
      serve({
        ...base,
        status: "open",
        salary_min: salary_min as unknown as number,
        salary_max: salary_max as unknown as number,
        salary_currency: "VND",
      });
      mount();
      const label = await screen.findByText("Salary");
      expect(label.parentElement).toHaveTextContent(expected);
    },
  );

  it("links to the evaluation criteria and shows the interview slots", async () => {
    serve({ ...base, interview_slot: 5 });
    mount();
    expect(
      await screen.findByRole("link", { name: "Evaluation" }),
    ).toHaveAttribute(
      "href",
      `/recruiter/job-postings/${postingId}/evaluation`,
    );
    // A funded posting no longer repeats the slot count in its header; the capacity card shows it.
    expect(screen.queryByText("Interview slots:")).not.toBeInTheDocument();
  });

  it("says when interview slots are not funded yet", async () => {
    serve(base);
    mount();
    expect(await screen.findByText("Interview slots:")).toHaveTextContent(
      "not funded yet",
    );
  });

  it("does not list applications before the posting is approved", async () => {
    serve(base);
    mount();
    expect(
      await screen.findByText(
        "Candidates can apply after an administrator approves this posting and you fund interview slots, which opens intake.",
      ),
    ).toBeInTheDocument();
    expect(
      mocks.get.mock.calls.some(([path]) =>
        String(path).endsWith("/applications"),
      ),
    ).toBe(false);
  });

  it("summarises the applications of an approved posting and links to the review inbox", async () => {
    serve({ ...base, status: "open", interview_slot: 5 });
    mount();
    const summary = await screen.findByRole("region", {
      name: "Applications",
    });
    expect(
      await within(summary).findByRole("link", {
        name: "Review 1 awaiting CV",
      }),
    ).toHaveAttribute(
      "href",
      `/recruiter/applications?status=pending&posting=${postingId}`,
    );
    expect(summary).toHaveTextContent("3 applications, 1 awaiting review");
    // The list itself lives in the inbox, so no row is rendered here.
    expect(screen.queryByText("Linh Tran")).not.toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(
      `/job-postings/${postingId}/applications`,
      { params: { limit: 20, offset: 0 }, signal: expect.any(AbortSignal) },
    );
  });

  it("shows the posting's sections as tabs and keeps Applications off until it takes applications", async () => {
    serve(base);
    mount();
    const tabs = await screen.findByRole("navigation", {
      name: "Posting sections",
    });
    expect(
      within(tabs).getByRole("link", { name: "Overview" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(tabs).getByRole("link", { name: "Questions" }),
    ).toHaveAttribute("href", `/recruiter/job-postings/${postingId}/questions`);
    const applications = within(tabs).getByRole("link", {
      name: /Applications/,
    });
    expect(applications).toHaveAttribute("aria-disabled", "true");
    expect(applications).not.toHaveAttribute("href");
    expect(applications).toHaveTextContent(
      /available once an administrator approves the posting/,
    );
  });

  it("opens the review inbox for this posting from the Applications tab once approved", async () => {
    serve({ ...base, status: "open", interview_slot: 5 });
    mount();
    const tabs = await screen.findByRole("navigation", {
      name: "Posting sections",
    });
    expect(
      within(tabs).getByRole("link", { name: "Applications" }),
    ).toHaveAttribute("href", `/recruiter/applications?posting=${postingId}`);
  });

  it.each([
    [
      "a bank ready to send",
      { ...base, review_submitted: false },
      "Review & submit",
      `/recruiter/job-postings/${postingId}/questions`,
    ],
    [
      "a posting without a bank",
      { ...base, review_submitted: false, core_question_count: 0 },
      "Set up questions",
      `/recruiter/job-postings/${postingId}/questions`,
    ],
    [
      "a rejected posting",
      { ...base, status: "rejected", reject_reason: "Vague." },
      "Edit and resubmit",
      `/recruiter/job-postings/${postingId}/questions`,
    ],
  ])("offers one next action for %s", async (_name, posting, label, href) => {
    serve(posting as Posting);
    mount();
    await screen.findByRole("heading", { level: 1, name: "Backend Engineer" });
    const link = screen.getByRole("link", { name: label });
    expect(link).toHaveAttribute("href", href);
    // The action is the header's single primary link, so the label is not repeated elsewhere.
    expect(screen.getAllByRole("link", { name: label })).toHaveLength(1);
  });

  it("offers no next action while the posting waits for review or after it ended", async () => {
    serve(base);
    mount();
    await screen.findByRole("heading", { level: 1, name: "Backend Engineer" });
    for (const label of [
      "Set up questions",
      "Review & submit",
      "Edit and resubmit",
      "Fund & publish",
      "Review applications",
    ])
      expect(
        screen.queryByRole("link", { name: label }),
      ).not.toBeInTheDocument();
  });

  it.each([
    ["Waiting for admin review", base, null],
    [
      "Rejected: see the reason below",
      { ...base, status: "rejected", reject_reason: "Vague." },
      null,
    ],
    [
      "Approved: fund interview slots to publish",
      { ...base, status: "open", interview_slot: null },
      null,
    ],
    [
      "2 of 5 interview slots approved",
      { ...base, status: "open", interview_slot: 5 },
      capacityState(),
    ],
    [
      "Intake closed: 2 of 5 slots approved",
      { ...base, status: "intake_closed", interview_slot: 5 },
      capacityState({ posting_status: "intake_closed" }),
    ],
    [
      "Intake closed: all 5 slots approved",
      { ...base, status: "intake_closed", interview_slot: 5 },
      capacityState({ posting_status: "intake_closed", cv_approvals: 5 }),
    ],
    [
      "Closed: 4 coins from unused slots returned to your wallet",
      { ...base, status: "closed", interview_slot: 5 },
      capacityState({ posting_status: "closed", refunded: 4 }),
    ],
    [
      "Closed: no unused slots to return",
      { ...base, status: "closed", interview_slot: 5 },
      capacityState({ posting_status: "closed", refunded: 0 }),
    ],
  ])("states where the posting stands: %s", async (line, posting, capacity) => {
    serve(posting as Posting, capacity);
    mount();
    expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it("leaves the slot figures out of the header when the capacity cannot be read", async () => {
    serve({ ...base, status: "open", interview_slot: 5 }, null);
    mount();
    await screen.findByRole("heading", { level: 1, name: "Backend Engineer" });
    expect(screen.queryByText(/interview slots approved/)).toBeNull();
  });

  it("keeps a saved voice that is no longer in the catalog", async () => {
    serve({ ...base, required_voice: { id: oldVoiceId, name: "Ben" } });
    mount();
    expect(
      await screen.findByRole("combobox", {
        name: "Interviewer voice",
      }),
    ).toHaveTextContent("Ben (no longer available)");
  });

  it("shows not found for a missing or someone else's posting", async () => {
    serve(failure(404, "JOB_POSTING_NOT_FOUND", "job posting not found"));
    mount();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't find this job posting",
      }),
    ).toBeInTheDocument();
  });

  it("drops stale edits and shows the saved requirements after a lock conflict", async () => {
    let current: Posting = {
      ...base,
      status: "rejected",
      reject_reason: "Vague.",
    };
    serve(current);
    mocks.patch.mockImplementation(() => {
      current = { ...base, core_question_count: 4 };
      serve(current);
      return Promise.reject(
        failure(
          409,
          "JOB_POSTING_REQUIREMENTS_LOCKED",
          "requirements are locked",
        ),
      );
    });
    mount();
    fireEvent.change(await screen.findByLabelText("Requirement 1"), {
      target: { value: "Golang" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    await deleteAllQuestions();
    expect(
      await screen.findByText(
        /seniority, requirements and refinement note are locked/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Go")).toBeInTheDocument();
    expect(screen.queryByText("Golang")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    ).toBeDisabled();
  });

  it("treats a malformed posting ID as not found", async () => {
    serve(failure(400, "VALIDATION_ERROR", "invalid job posting ID"));
    mount();
    expect(
      await screen.findByRole("heading", {
        name: "We couldn't find this job posting",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
  });

  it("never shows the server's message, only text chosen by its error code", async () => {
    serve(base);
    mocks.patch.mockRejectedValue(
      failure(500, "INTERNAL_ERROR", "pq: connection refused"),
    );
    mount();
    await choosePlace("Huế");
    fireEvent.click(
      screen.getByRole("button", {
        name: /Save changes|Confirm & generate questions/,
      }),
    );
    await confirm("Continue & withdraw");

    expect(
      await screen.findByText(
        "We couldn't save your changes. Your changes are still here.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/pq: connection refused/),
    ).not.toBeInTheDocument();
  });

  it("renders the posting in Vietnamese", async () => {
    serve({ ...base, status: "open", interview_slot: null });
    mount("vi");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Backend Engineer",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Chờ nạp lượt")).toBeInTheDocument();
    expect(screen.getByText(/Tạo ngày/)).toBeInTheDocument();
    expect(screen.getByText("chưa nạp")).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Các phần của tin tuyển dụng" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Tiến trình tin tuyển dụng" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tin tuyển dụng" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Tin tuyển dụng đã được duyệt nên không thể chỉnh sửa/),
    ).toBeInTheDocument();
    expect(screen.getByText("Senior")).toBeInTheDocument();
    // Applications: three in all, one waiting; the counts are rich text inside one sentence.
    expect(await screen.findByText(/đang chờ xét duyệt/)).toHaveTextContent(
      "3 đơn ứng tuyển, 1 đang chờ xét duyệt",
    );
    expect(
      screen.getByRole("link", { name: "Xét duyệt 1 CV đang chờ" }),
    ).toBeInTheDocument();
  });

  it("renders the editable form in Vietnamese with translated field errors", async () => {
    serve(base);
    mount("vi");

    const title = await screen.findByLabelText("Tiêu đề");
    fireEvent.change(title, { target: { value: "x" } });
    fireEvent.change(title, { target: { value: "" } });
    fireEvent.blur(title);

    expect(
      await screen.findByText("Hãy nhập tiêu đề cho tin tuyển dụng."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Địa điểm")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Lưu thay đổi" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Chỉnh sửa tin tuyển dụng" }),
    ).toBeInTheDocument();
  });

  it("reflects incomplete grading on Overview instead of claiming Ready to submit", async () => {
    serve({ ...base, review_submitted: false }, null, {
      bank: {
        questions: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            content: "Explain Go channels.",
            grading_incomplete: true,
          },
        ],
        grading_ready: false,
        grading_incomplete_count: 1,
        posting_status: "pending",
        editable: true,
        max_question_length: 1000,
        generation_size: 8,
        review_submitted: false,
      },
    });
    mount();

    expect(
      await screen.findByRole("link", { name: "Finish grading setup" }),
    ).toHaveAttribute("href", `/recruiter/job-postings/${postingId}/questions`);
    expect(
      screen.queryByRole("link", { name: "Review & submit" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/need a scoring guide and reference answer/i),
    ).toBeInTheDocument();
  });

  it("allows submitting directly from Overview when the bank is ready", async () => {
    const draft = { ...base, review_submitted: false };
    serve(draft, null, {
      bank: {
        questions: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            content: "Explain Go channels.",
            grading_incomplete: false,
            grading_issues: [],
          },
        ],
        grading_ready: true,
        grading_incomplete_count: 0,
        posting_status: "pending",
        editable: true,
        max_question_length: 1000,
        generation_size: 8,
        review_submitted: false,
      },
      weights: {
        configured: false,
        using_defaults: true,
        editable: true,
        posting_status: "pending",
        total: 100,
        weights: [
          {
            metric_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            name: "Technical accuracy",
            percentage: 100,
          },
        ],
      },
    });
    mocks.post.mockResolvedValue(
      envelope({ ...draft, review_submitted: true }),
    );
    mount();

    const submitBtn = await screen.findByRole("button", {
      name: "Submit for approval",
    });
    fireEvent.click(submitBtn);
    const dialog = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    const confirmBtn = within(dialog).getByRole("button", {
      name: "Submit for approval",
    });
    await within(dialog).findByText("Default criteria · equal weights");
    expect(confirmBtn).toBeDisabled();
    fireEvent.click(
      within(dialog).getByRole("checkbox", {
        name: /I have read and agree to the Job Posting Policy/,
      }),
    );
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        `/job-postings/${postingId}/submit`,
        { policy_version: postingPolicy.version },
      ),
    );
    expect(mocks.toast).toHaveBeenCalledWith("Submitted for approval");
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith("/recruiter/job-postings"),
    );
  });

  it("shows the Withdrawn status and banner on Overview and includes inconsistency warning when editing title in review", async () => {
    serve({
      ...base,
      review_submitted: false,
      review_withdrawn_at: "2026-10-13T08:00:00Z",
    });
    const { unmount } = renderWithIntl(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false, gcTime: Infinity } },
          })
        }
      >
        <JobPostingDetail postingId={postingId} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Withdrawn")).toBeInTheDocument();
    expect(screen.getByText("Submission withdrawn")).toBeInTheDocument();
    unmount();

    serve(base);
    mount();
    fireEvent.change(await screen.findByLabelText("Title"), {
      target: { value: "Staff Backend Engineer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Withdraw from admin review?",
    });
    expect(dialog).toHaveTextContent(
      /8 interview questions that may need review/i,
    );
  });

  it("guards unsaved edits on Overview and opens Save questions to Bank first in a new tab without losing edits", async () => {
    serve({ ...base, status: "rejected", reject_reason: "Vague." });
    mount();
    const req = await screen.findByLabelText("Requirement 1");
    fireEvent.change(req, { target: { value: "Golang" } });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Your changes affect the interview questions",
    });
    // Nothing is lost by keeping the questions, so the link only shows for a choice that deletes some.
    expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("radio", {
        name: /delete all and create a new set/i,
      }),
    );
    const saveFirstLink = within(dialog).getByRole("link", {
      name: /Save the current questions to your Question Bank first/i,
    });
    expect(saveFirstLink).toHaveAttribute(
      "href",
      `/recruiter/job-postings/${postingId}/questions`,
    );
    expect(saveFirstLink).toHaveAttribute("target", "_blank");
    expect(mocks.push).not.toHaveBeenCalled();

    // Closing dialog keeps edits intact and navigating via an in-app link triggers the unsaved-changes guard
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Go back and edit" }),
    );
    expect(screen.getByLabelText("Requirement 1")).toHaveValue("Golang");
    fireEvent.click(screen.getByRole("link", { name: "Postings" }));
    expect(
      await screen.findByRole("dialog", { name: "Leave without saving?" }),
    ).toBeInTheDocument();
  });
});

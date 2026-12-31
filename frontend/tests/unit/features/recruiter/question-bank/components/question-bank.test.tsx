import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { QuestionBank } from "@/features/recruiter/question-bank/components/question-bank";
import { postingPolicy } from "@/lib/posting-policy/posting-policy";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  getPosting: vi.fn(),
  getWeights: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  toast: vi.fn(),
  toastError: vi.fn(),
  push: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Rec Ruiter",
    email: "rec@example.com",
    role: "recruiter" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    // Review reads both posting metadata and the effective evaluation weights.
    get: (path: string, ...rest: unknown[]) =>
      path.endsWith("/questions")
        ? mocks.get(path, ...rest)
        : path.endsWith("/evaluation-weights")
          ? mocks.getWeights(path, ...rest)
          : mocks.getPosting(path, ...rest),
    post: mocks.post,
    patch: mocks.patch,
    delete: mocks.delete,
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.toast, error: mocks.toastError },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));

const grading = {
  rubric_id: null,
  expected_answer: "Key points.",
  grading_incomplete: false,
  grading_issues: [],
  revision: "a".repeat(64),
};
const postingId = "33333333-3333-4333-8333-333333333333";
const q1 = {
  ...grading,
  id: "44444444-4444-4444-8444-444444444441",
  content: "Explain Go channels.",
};
const q2 = {
  ...grading,
  id: "44444444-4444-4444-8444-444444444442",
  content: "How do you index a table?",
};
const bank = (overrides: Record<string, unknown> = {}) => ({
  questions: [q1, q2],
  posting_status: "pending",
  editable: true,
  max_question_length: 1000,
  review_submitted: false,
  generation_size: 10,
  grading_ready: true,
  grading_incomplete_count: 0,
  ...overrides,
});
const posting = {
  id: postingId,
  title: "Backend Engineer",
  status: "pending",
  reject_reason: null,
  raw_text: "A technical role",
  has_document: true,
  seniority_level: "senior",
  requirements: [],
  refinement_note: "",
  review_submitted: false,
  location: null,
  employment_type: null,
  salary_min: null,
  salary_max: null,
  salary_currency: "USD",
  interview_duration: null,
  interview_slot: null,
  required_avatar: null,
  required_voice: null,
  core_question_count: 2,
  created_at: "2026-10-12T08:00:00Z",
};
const envelope = (data: unknown) => ({ data: { success: true, data } });
function failure(status: number, code: string, message: string) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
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
      <QuestionBank postingId={postingId} />
    </QueryClientProvider>,
    { locale },
  );
  return client;
}
const path = `/job-postings/${postingId}/questions`;

async function openAddForm() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Add a question" }),
  );
  return screen.findByRole("form", { name: "Add a question" });
}

const agreement = (review: HTMLElement) =>
  within(review).getByRole("checkbox", {
    name: /I have read and agree to the Job Posting Policy/,
  });

async function confirmReview(
  review: HTMLElement,
  name = "Submit for approval",
) {
  const confirm = within(review).getByRole("button", { name });
  if (agreement(review).getAttribute("aria-checked") !== "true")
    fireEvent.click(agreement(review));
  // The effective weights are fetched when review opens; wait until the user can confirm.
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of [mocks.get, mocks.post, mocks.patch, mocks.delete])
    fn.mockReset();
  mocks.getPosting.mockResolvedValue(envelope(posting));
  mocks.getWeights.mockReset();
  mocks.getWeights.mockResolvedValue(
    envelope({
      configured: false,
      using_defaults: true,
      editable: true,
      posting_status: "pending",
      total: 100,
      weights: [
        {
          metric_id: "77777777-7777-4777-8777-777777777777",
          name: "Technical correctness",
          percentage: 100,
        },
      ],
    }),
  );
});

describe("QuestionBank", () => {
  it("lists the questions of an editable bank", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mount();
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Interview Questions",
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Explain Go channels.")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(path, expect.anything());
    expect(
      within(screen.getByRole("region", { name: "Questions" })).getByText(
        "2 questions",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit question 1" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add a question" }),
    ).toBeInTheDocument();
  });

  it("is read-only with the reason when the posting is no longer pending", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ posting_status: "open", editable: false })),
    );
    mount();
    expect(
      await screen.findByText(/so its interview questions are read-only/i),
    ).toHaveTextContent("This posting is approved");
    expect(
      screen.queryByRole("button", { name: /edit question/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Add a question" }),
    ).not.toBeInTheDocument();
  });

  it("generates questions for an empty bank and allows appending more", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ questions: [], editable: true })),
    );
    let resolve: (value: unknown) => void = () => {};
    mocks.post.mockReturnValue(new Promise((r) => (resolve = r)));
    mount();
    const generateBtn = await screen.findByRole("button", {
      name: "Generate 10 with AI",
    });
    fireEvent.click(generateBtn);
    await waitFor(() => expect(generateBtn).toBeDisabled());
    expect(mocks.post).toHaveBeenCalledWith(
      `/job-postings/${postingId}/questions/generate`,
      { count: 10 },
    );
    resolve(envelope({ questions: [q1] }));
    expect(await screen.findByText("Explain Go channels.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Generate 5 more with AI" }),
    ).toBeEnabled();
  });

  it("disables add, import, and AI generation once the question pool target is reached", async () => {
    mocks.get.mockResolvedValue(
      envelope(
        bank({
          questions: [q1],
          target_question_count: 1,
          editable: true,
        }),
      ),
    );
    mount();
    expect(
      await screen.findByRole("button", { name: "Add from Question Bank" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "All questions added" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Add a question" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/All 1\/1 interview questions are ready/),
    ).toBeInTheDocument();
  });

  it("explains a failed generation from its error code", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ questions: [], editable: true })),
    );
    mocks.post.mockRejectedValue(
      failure(
        409,
        "REQUIREMENTS_NOT_CONFIRMED",
        "confirm the job description requirements before generating questions",
      ),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Generate 10 with AI",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Confirm the requirements first.",
    );
    expect(screen.queryByText(/before generating questions/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Generate 10 with AI" }),
    ).toBeEnabled();
  });

  it("offers no generation when the server has it switched off", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ questions: [], generation_size: 0 })),
    );
    mount();
    expect(
      await screen.findByText(/automatic generation isn.t available/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /generate/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add from Question Bank" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Write a question" }),
    ).toBeEnabled();
  });

  it("adds a question with exactly the body Go accepts", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    const added = {
      id: "44444444-4444-4444-8444-444444444443",
      content: "What is a goroutine leak?",
    };
    mocks.post.mockResolvedValue(envelope(added));
    mount();
    const form = await openAddForm();
    fireEvent.change(within(form).getByLabelText("Add a question"), {
      target: { value: "  What is a goroutine leak?  " },
    });
    fireEvent.click(
      await within(form).findByRole("button", { name: "Add question" }),
    );
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(path, {
        content: "What is a goroutine leak?",
      }),
    );
    expect(
      await screen.findByRole("dialog", {
        name: "Scoring setup for question 3",
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "View in scoring guide group" }),
    );
    expect(
      await screen.findByText("What is a goroutine leak?"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Questions" })).getByText(
        "3 questions",
      ),
    ).toBeInTheDocument();
  });

  it("uses the server limit for the length check", async () => {
    mocks.get.mockResolvedValue(envelope(bank({ max_question_length: 10 })));
    mount();
    const form = await openAddForm();
    fireEvent.change(within(form).getByLabelText("Add a question"), {
      target: { value: "This question is too long" },
    });
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "10 characters or fewer",
    );
    expect(
      within(form).getByRole("button", { name: "Add question" }),
    ).toBeDisabled();
  });

  it("keeps the edit draft when saving fails", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.patch.mockRejectedValue(
      failure(500, "INTERNAL_ERROR", "something went wrong"),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit question 1" }),
    );
    const field = screen.getByRole("textbox", { name: "Edit question 1" });
    fireEvent.change(field, {
      target: { value: "Explain buffered channels." },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Save question" }),
    );
    await waitFor(() =>
      expect(mocks.patch).toHaveBeenCalledWith(`${path}/${q1.id}`, {
        previous_revision: q1.revision,
        content: "Explain buffered channels.",
      }),
    );
    expect(
      await screen.findByText(
        "We couldn't save the question. Your edit is still here.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("something went wrong")).toBeNull();
    expect(
      screen.getByRole("textbox", { name: "Edit question 1" }),
    ).toHaveValue("Explain buffered channels.");
  });

  it("explains why a used question can't be deleted", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.delete.mockRejectedValue(
      failure(
        409,
        "CORE_QUESTION_IN_USE",
        "this question was already used in an interview",
      ),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete question 2" }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete question" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This question is in use and can't be removed.",
    );
    expect(screen.getByText("How do you index a table?")).toBeInTheDocument();
  });

  it("deletes a question after confirmation", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.delete.mockResolvedValue({ status: 204 });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete question 2" }),
    );
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete question",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByText("How do you index a table?"),
      ).not.toBeInTheDocument(),
    );
    expect(mocks.delete).toHaveBeenCalledWith(`${path}/${q2.id}`);
  });

  it("refreshes into read-only when the posting was locked meanwhile", async () => {
    mocks.get
      .mockResolvedValueOnce(envelope(bank()))
      .mockResolvedValue(
        envelope(bank({ posting_status: "open", editable: false })),
      );
    mocks.post.mockRejectedValue(
      failure(
        409,
        "QUESTION_BANK_LOCKED",
        "the question bank can only be changed while the job posting is pending",
      ),
    );
    mount();
    const form = await openAddForm();
    fireEvent.change(within(form).getByLabelText("Add a question"), {
      target: { value: "New one?" },
    });
    fireEvent.click(
      await within(form).findByRole("button", { name: "Add question" }),
    );
    expect(
      await within(screen.getByRole("dialog")).findByText(
        "The question bank can't be changed at this stage.",
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/so its interview questions are read-only/i),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("shows access denied for a non-owner or wrong role", async () => {
    mocks.get.mockRejectedValue(
      failure(
        403,
        "FORBIDDEN",
        "only recruiters can manage a job posting's question bank",
      ),
    );
    mount();
    expect(
      await screen.findByRole("heading", {
        name: /don't have access to these interview questions/i,
      }),
    ).toBeInTheDocument();
  });

  it("shows a missing posting without a retry", async () => {
    mocks.get.mockRejectedValue(
      failure(404, "JOB_POSTING_NOT_FOUND", "job posting not found"),
    );
    mount();
    expect(
      await screen.findByRole("heading", {
        name: "This job posting doesn't exist",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
  });

  it("retries after a load failure", async () => {
    mocks.get
      .mockRejectedValueOnce(failure(500, "INTERNAL_ERROR", "boom"))
      .mockResolvedValue(envelope(bank()));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Explain Go channels.")).toBeInTheDocument();
  });
});

describe("why submission is unavailable", () => {
  const submit = async () =>
    screen.findByRole("button", { name: "Submit for approval" });

  it("says a bank needs a question before it can be sent", async () => {
    mocks.get.mockResolvedValue(envelope(bank({ questions: [] })));
    mount();
    const button = await submit();
    expect(button).toBeDisabled();
    const reason = screen.getByText(
      "Generate or add at least one question to submit.",
    );
    expect(button).toHaveAttribute("aria-describedby", reason.id);
  });

  it("names the question still being edited", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mount();
    const button = await submit();
    expect(button).toBeEnabled();
    expect(screen.queryByText(/to submit\.$/)).not.toBeInTheDocument();
    expect(button).not.toHaveAttribute("aria-describedby");

    fireEvent.click(screen.getByRole("button", { name: "Edit question 1" }));
    expect(button).toBeDisabled();
    expect(
      screen.getByText(
        "Save or cancel the question you are editing to submit.",
      ),
    ).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-describedby", "submit-block-reason");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(button).toBeEnabled();
  });

  it("names the new question that was started but not added", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mount();
    const button = await submit();
    const form = await openAddForm();
    fireEvent.change(within(form).getByLabelText("Add a question"), {
      target: { value: "Describe a hard bug you fixed." },
    });
    await waitFor(() => expect(button).toBeDisabled());
    expect(
      screen.getByText("Add or discard the question you started to submit."),
    ).toBeInTheDocument();
  });
});

describe("submission follows question review", () => {
  it("makes evaluation criteria accessible before the first submission", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mount();

    // The weights open in place, under the questions they score.
    expect(
      await screen.findByRole("button", { name: "Evaluation Criteria" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("lets the recruiter inspect and cancel the final review without submitting", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mount();

    fireEvent.click(
      await screen.findByRole("button", { name: "Submit for approval" }),
    );
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    expect(within(review).getByText("Backend Engineer")).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
    fireEvent.click(within(review).getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Review & submit" }),
      ).not.toBeInTheDocument(),
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it.each([
    ["pending", "Submit for approval", "submit"],
    ["rejected", "Resubmit for approval", "resubmit"],
  ])(
    "keeps a %s posting from being sent until the recruiter agrees to the policy",
    async (status, name, action) => {
      mocks.get.mockResolvedValue(envelope(bank({ posting_status: status })));
      mocks.getPosting.mockResolvedValue(envelope({ ...posting, status }));
      mocks.post.mockResolvedValue(
        envelope({ ...posting, review_submitted: true }),
      );
      mount();
      const open = async () => {
        fireEvent.click(await screen.findByRole("button", { name }));
        const review = await screen.findByRole("dialog", {
          name: "Review & submit",
        });
        await within(review).findByText("Default criteria · equal weights");
        return review;
      };

      let review = await open();
      const box = agreement(review);
      expect(box).not.toBeChecked();
      expect(box).toBeRequired();
      expect(box).toHaveAccessibleDescription(
        "You can submit only after you tick this box.",
      );
      const link = within(review).getByRole("link", {
        name: "Job Posting Policy (opens in a new tab)",
      });
      expect(link).toHaveAttribute("href", "/posting-policy");
      expect(link).toHaveAttribute("target", "_blank");
      expect(within(review).getByRole("button", { name })).toBeDisabled();
      fireEvent.click(box);
      expect(within(review).getByRole("button", { name })).toBeEnabled();
      fireEvent.click(box);
      expect(within(review).getByRole("button", { name })).toBeDisabled();

      // Closing forgets the answer, so every opening asks again.
      fireEvent.click(box);
      fireEvent.click(within(review).getByRole("button", { name: "Cancel" }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      review = await open();
      expect(agreement(review)).not.toBeChecked();
      expect(within(review).getByRole("button", { name })).toBeDisabled();
      expect(mocks.post).not.toHaveBeenCalled();

      await confirmReview(review, name);
      await waitFor(() =>
        expect(mocks.post).toHaveBeenCalledWith(
          `/job-postings/${postingId}/${action}`,
          { policy_version: postingPolicy.version },
        ),
      );
    },
  );

  it.each([
    [
      "en",
      "Submit for approval",
      "The Job Posting Policy has a new version. Reload the page, read the new version and agree to it, then submit again.",
    ],
    [
      "vi",
      "Gửi duyệt",
      "Chính sách đăng tin tuyển dụng đã có phiên bản mới. Hãy tải lại trang, đọc phiên bản mới và đồng ý, rồi gửi duyệt lại.",
    ],
  ] as const)(
    "tells an old tab to reload when the policy changed, in %s",
    async (locale, name, message) => {
      mocks.get.mockResolvedValue(envelope(bank()));
      mocks.post.mockRejectedValue(
        failure(409, "JOB_POSTING_POLICY_NOT_ACCEPTED", "backend english"),
      );
      mount(locale);
      fireEvent.click(await screen.findByRole("button", { name }));
      const review = await screen.findByRole("dialog");
      fireEvent.click(within(review).getByRole("checkbox"));
      const confirm = within(review).getByRole("button", { name });
      await waitFor(() => expect(confirm).toBeEnabled());
      fireEvent.click(confirm);

      expect(await within(review).findByText(message)).toBeInTheDocument();
      expect(screen.queryByText("backend english")).not.toBeInTheDocument();
    },
  );

  it("asks for a second confirmation when the bank is short of its target", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ questions: [q1], target_question_count: 3 })),
    );
    mocks.post.mockResolvedValue(
      envelope({ ...posting, review_submitted: true }),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Submit for approval" }),
    );
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    await confirmReview(review);
    const short = await screen.findByRole("dialog", {
      name: "Fewer questions than your target",
    });
    expect(short).toHaveTextContent("Your target is 3 questions");
    expect(short).toHaveTextContent("this posting has 1");
    expect(mocks.post).not.toHaveBeenCalled();
    fireEvent.click(
      within(short).getByRole("button", { name: "Add more questions" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Fewer questions than your target",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(mocks.post).not.toHaveBeenCalled();
    // Coming back keeps the agreement: it is asked for once per submission.
    const again = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    expect(agreement(again)).toBeChecked();
    fireEvent.click(
      within(again).getByRole("button", { name: "Submit for approval" }),
    );
    fireEvent.click(
      within(
        await screen.findByRole("dialog", {
          name: "Fewer questions than your target",
        }),
      ).getByRole("button", { name: "Continue" }),
    );
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        `/job-postings/${postingId}/submit`,
        { policy_version: postingPolicy.version },
      ),
    );
  });

  it("refreshes into Resubmit when the Admin rejected the posting meanwhile", async () => {
    mocks.get
      .mockResolvedValueOnce(envelope(bank()))
      .mockResolvedValue(envelope(bank({ posting_status: "rejected" })));
    mocks.post.mockRejectedValue(
      failure(
        409,
        "JOB_POSTING_NOT_PENDING",
        "only a pending job posting can be submitted",
      ),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Submit for approval" }),
    );
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    await confirmReview(review);
    expect(
      await screen.findByRole("button", { name: "Resubmit for approval" }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("submits a generated bank and returns to My Job Postings after confirmation", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.post.mockResolvedValue(
      envelope({ ...posting, review_submitted: true }),
    );
    mount();
    const send = await screen.findByRole("button", {
      name: "Submit for approval",
    });
    expect(mocks.post).not.toHaveBeenCalled();
    fireEvent.click(send);
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    expect(within(review).getByText("Backend Engineer")).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
    await confirmReview(review);
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        `/job-postings/${postingId}/submit`,
        { policy_version: postingPolicy.version },
      ),
    );
    expect(mocks.push).toHaveBeenCalledWith("/recruiter/job-postings");
    expect(mocks.toast).toHaveBeenCalledWith("Submitted for approval");
    expect(
      await screen.findByText(/^Submitted for approval\./),
    ).toBeInTheDocument();
  });
  it("resubmits a rejected posting only after confirming the final review", async () => {
    mocks.get.mockResolvedValue(envelope(bank({ posting_status: "rejected" })));
    mocks.getPosting.mockResolvedValue(
      envelope({
        ...posting,
        status: "rejected",
        reject_reason: "Clarify the role.",
      }),
    );
    mocks.post.mockResolvedValue(
      envelope({ ...posting, review_submitted: true }),
    );
    mount();

    fireEvent.click(
      await screen.findByRole("button", { name: "Resubmit for approval" }),
    );
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });
    expect(mocks.post).not.toHaveBeenCalled();
    await confirmReview(review, "Resubmit for approval");

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        `/job-postings/${postingId}/resubmit`,
        { policy_version: postingPolicy.version },
      ),
    );
  });
  it("blocks confirmation when evaluation criteria cannot be loaded", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.getWeights.mockRejectedValue(
      failure(503, "SERVICE_UNAVAILABLE", "Evaluation unavailable"),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Submit for approval" }),
    );
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });

    expect(await within(review).findByRole("alert")).toHaveTextContent(
      "We couldn't load the criteria.",
    );
    fireEvent.click(agreement(review));
    expect(
      within(review).getByRole("button", { name: "Submit for approval" }),
    ).toBeDisabled();
    expect(mocks.post).not.toHaveBeenCalled();
  });
  it("blocks submission while a question draft is unsaved", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mount();
    const send = await screen.findByRole("button", {
      name: "Submit for approval",
    });
    fireEvent.change(within(await openAddForm()).getByRole("textbox"), {
      target: { value: "Unsaved question" },
    });
    await waitFor(() => expect(send).toBeDisabled());
    expect(mocks.post).not.toHaveBeenCalled();
  });
  it("withdraws the submission when the last question is deleted", async () => {
    mocks.get
      .mockResolvedValueOnce(
        envelope(bank({ questions: [q1], review_submitted: true })),
      )
      .mockResolvedValue(
        envelope(
          bank({
            questions: [],
            review_submitted: false,
            review_withdrawn_at: "2026-12-08T10:00:00Z",
          }),
        ),
      );
    mocks.delete.mockResolvedValue({ status: 204 });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete question 1" }),
    );
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete question",
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Submit for approval" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/needs at least one question before you can submit it/),
    ).toBeInTheDocument();
    expect(mocks.toast).toHaveBeenCalledWith("Question deleted", {
      description: expect.stringMatching(/left the review queue/),
    });
  });

  it("renders the bank, its dialogs and errors in Vietnamese", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.delete.mockRejectedValue(
      failure(409, "CORE_QUESTION_IN_USE", "this question was already used"),
    );
    mount("vi");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Câu hỏi phỏng vấn",
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Ứng viên không bao giờ thấy các câu hỏi này."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Bản nháp")).toHaveLength(1);
    expect(screen.getAllByText("2 câu hỏi")).toHaveLength(1);
    // The questions themselves are content and stay as stored.
    expect(screen.getByText("How do you index a table?")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Thêm câu hỏi" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Xóa câu hỏi 2" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Xóa câu hỏi này?" }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Xóa câu hỏi" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Câu hỏi này đang được sử dụng nên không thể xóa.",
    );
  });

  it("explains a read-only bank in Vietnamese", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ posting_status: "intake_closed", editable: false })),
    );
    mount("vi");

    expect(
      await screen.findByText(
        "Tin tuyển dụng này đã ngừng nhận đơn nên các câu hỏi phỏng vấn chỉ để xem.",
      ),
    ).toBeInTheDocument();
  });
});

// KAN-377: the bank screen says which metrics no question measures, keeps Submit off until they are
// covered, and takes the new verdict from the server after every change.
const metricA = "88888888-8888-4888-8888-888888888881";
const failingCoverage = {
  passes: false,
  assessed: true,
  covered: 4,
  total: 5,
  question_limit: 8,
  missing_metrics: [
    {
      id: metricA,
      name: "Depth of Understanding",
      suggested_rubrics: [
        {
          id: "99999999-9999-4999-8999-999999999991",
          name: "Explain a mechanism",
        },
      ],
    },
  ],
  exceeds_limit: false,
  min_questions: 0,
};
const passingCoverage = {
  ...failingCoverage,
  passes: true,
  covered: 5,
  missing_metrics: [],
};

describe("metric coverage of the bank", () => {
  it("warns about the missing metric, blocks Submit, and clears both once a change covers it", async () => {
    mocks.get
      .mockResolvedValueOnce(envelope(bank({ coverage: failingCoverage })))
      .mockResolvedValue(envelope(bank({ coverage: passingCoverage })));
    mocks.patch.mockResolvedValue(
      envelope({ ...q1, content: "Explain buffered channels." }),
    );
    mount();

    expect(
      await screen.findByRole("heading", {
        name: "Evaluation Areas Covered",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "4");
    expect(screen.getByText("Not measured:")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Assign a scoring guide that covers it, for example Explain a mechanism.",
      ),
    ).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Submit for approval" });
    expect(submit).toBeDisabled();
    expect(
      screen.getByText("Cover every evaluation area to submit."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit question 1" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Edit question 1" }), {
      target: { value: "Explain buffered channels." },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Save question" }),
    );

    await waitFor(() =>
      expect(screen.queryByText("Not measured:")).not.toBeInTheDocument(),
    );
    // A covered bank shrinks to a count on the Evaluation Criteria button.
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Evaluation Criteria\s*5\/5/ }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Submit for approval" }),
      ).toBeEnabled(),
    );
    // The question the Recruiter just saved is still the local one: only the coverage was reread.
    expect(screen.getByText("Explain buffered channels.")).toBeInTheDocument();
  });

  it("shows no coverage line for a bank the server did not assess", async () => {
    mocks.get.mockResolvedValue(
      envelope(bank({ coverage: { ...passingCoverage, assessed: false } })),
    );
    mount();
    expect(
      await screen.findByRole("button", { name: "Submit for approval" }),
    ).toBeEnabled();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
  });

  it("stops the review dialog when the weights changed meanwhile and the bank no longer covers", async () => {
    mocks.get.mockResolvedValue(envelope(bank({ coverage: passingCoverage })));
    mocks.getWeights.mockResolvedValue(
      envelope({
        configured: true,
        using_defaults: false,
        editable: true,
        posting_status: "pending",
        total: 100,
        weights: [
          {
            metric_id: metricA,
            name: "Depth of Understanding",
            percentage: 100,
          },
        ],
        coverage: failingCoverage,
      }),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Submit for approval" }),
    );
    const review = await screen.findByRole("dialog", {
      name: "Review & submit",
    });

    expect(
      await within(review).findByText("Not measured:"),
    ).toBeInTheDocument();
    fireEvent.click(agreement(review));
    expect(
      within(review).getByRole("button", { name: "Submit for approval" }),
    ).toBeDisabled();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("explains a refused submission with the coverage code and rereads the bank", async () => {
    mocks.get.mockResolvedValue(envelope(bank({ coverage: passingCoverage })));
    mocks.post.mockRejectedValue(
      failure(409, "METRIC_COVERAGE_INCOMPLETE", "backend english"),
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Submit for approval" }),
    );
    await confirmReview(
      await screen.findByRole("dialog", { name: "Review & submit" }),
    );

    expect(
      await screen.findByText(
        "This posting's interview questions don't cover every evaluation area yet. Fix the coverage and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("backend english")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it("renders the warning in Vietnamese", async () => {
    mocks.get.mockResolvedValue(envelope(bank({ coverage: failingCoverage })));
    mount("vi");

    expect(
      await screen.findByRole("heading", {
        name: "Mảng đánh giá đã phủ",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Chưa có câu đo:")).toBeInTheDocument();
    expect(
      screen.getByText("Hãy phủ đủ mảng đánh giá để gửi duyệt."),
    ).toBeInTheDocument();
  });
});

describe("difficulty of the bank (KAN-412)", () => {
  const gap = {
    metric_id: "77777777-7777-4777-8777-777777777777",
    metric_name: "Technical correctness",
    missing: ["hard"],
  };
  it("shows each question's difficulty and rereads the bank after a write that carries coverage", async () => {
    mocks.get
      .mockResolvedValueOnce(
        envelope(
          bank({
            questions: [{ ...q1, difficulty: "easy" }, q2],
            difficulty_gaps: [gap],
          }),
        ),
      )
      .mockResolvedValue(envelope(bank({ difficulty_gaps: [] })));
    // The write reply has coverage but never gaps: the page must still reread the bank.
    mocks.patch.mockResolvedValue(
      envelope({
        ...q1,
        content: "Explain buffered channels.",
        coverage: passingCoverage,
      }),
    );
    mount();

    expect(await screen.findByText("Difficulty: Easy")).toBeInTheDocument();
    expect(screen.getByText("Difficulty: Medium")).toBeInTheDocument();
    // The bank no longer lists which difficulty each evaluation area misses.
    expect(screen.queryByText(/no Hard question/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit question 1" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Edit question 1" }), {
      target: { value: "Explain buffered channels." },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Save question" }),
    );
    await waitFor(() => expect(mocks.get.mock.calls.length).toBeGreaterThan(1));
  });

  it("reports partial bulk delete failure and keeps only failed questions selected", async () => {
    mocks.get.mockResolvedValue(envelope(bank()));
    mocks.delete
      .mockResolvedValueOnce({ data: { success: true } })
      .mockRejectedValueOnce(failure(500, "INTERNAL", "boom"));
    mount();

    await screen.findByText("Explain Go channels.");
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select question 1" }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select question 2" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    fireEvent.click(
      screen.getByRole("button", { name: /Delete 2 questions/i }),
    );

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Deleted 1 questions, but 1 could not be deleted. The failed questions remain selected.",
    );
    expect(screen.queryByText("Explain Go channels.")).not.toBeInTheDocument();
    expect(screen.getByText("How do you index a table?")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select question 1" }),
    ).toHaveAttribute("aria-checked", "true");
  });
});

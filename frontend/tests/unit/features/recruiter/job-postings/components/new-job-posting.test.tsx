import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { choosePlace } from "@tests/helpers/choose-place";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { NewJobPosting } from "@/features/recruiter/job-postings/components/new-job-posting";
import {
  mockStoragePut,
  storageUrl,
  uploadId,
  uploadTicket,
} from "@tests/helpers/storage-upload";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  check: vi.fn(),
  replace: vi.fn(),
  toast: vi.fn(),
  warn: vi.fn(),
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
    // The AI check before a save has its own mock, so the others count only the requests of the form.
    post: (path: string, ...rest: unknown[]) =>
      (path === "/job-postings/check-draft" ? mocks.check : mocks.post)(
        path,
        ...rest,
      ),
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock("goey-toast", () => ({
  gooeyToast: { success: mocks.toast, warning: mocks.warn },
}));
vi.mock("@/components/avatar-viewer/avatar-viewer", () => ({
  AvatarViewer: ({ label }: { label: string }) => (
    <div role="img" aria-label={label} />
  ),
}));

const avatarId = "44444444-4444-4444-8444-444444444444";
const voiceId = "55555555-5555-4555-8555-555555555555";
const postingId = "33333333-3333-4333-8333-333333333333";
const jdText = "We build Go services on PostgreSQL for payments. ".repeat(3);
const envelope = <T,>(data: T) => ({ data: { success: true, data } });
const pageOf = <T,>(items: T[]) =>
  envelope({
    items,
    pagination: { limit: 100, offset: 0, total: items.length },
  });
const avatar = {
  id: avatarId,
  name: "Linh",
  personality: "Calm",
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};
const created = {
  id: postingId,
  title: "Backend Engineer",
  status: "pending",
  reject_reason: null,
  raw_text: jdText,
  has_document: true,
  seniority_level: "senior",
  requirements: [
    { name: "Go", target: "programming_language", type: "required" },
  ],
  location: null,
  employment_type: null,
  salary_min: null,
  salary_max: null,
  salary_currency: "USD",
  interview_duration: null,
  interview_slot: null,
  required_avatar: { id: avatarId, name: "Linh" },
  required_voice: { id: voiceId, name: "Ava" },
  refinement_note: "",
  review_submitted: false,
  core_question_count: 0,
  created_at: "2026-10-12T08:00:00Z",
};
// The body of POST /job-postings/:id/questions/generate.
const generated = {
  questions: [
    { id: "88888888-8888-4888-8888-888888888888", content: "Explain Go." },
  ],
};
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
      <NewJobPosting />
    </QueryClientProvider>,
    { locale },
  );
  return client;
}
async function choose(label: string, option: string) {
  fireEvent.click(await screen.findByRole("combobox", { name: label }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
const documentId = "66666666-6666-4666-8666-666666666666";
// The whole-form flows click through every step; on a busy machine they outlast the 5s default.
const LONG_FLOW_MS = 15_000;
const pdf = (name = "backend.pdf", size = 1024) =>
  new File([new Uint8Array(size)], name, { type: "application/pdf" });
const pickFile = (file: File) => {
  const input = document.getElementById("posting-pdf");
  if (!input) throw new Error("PDF input not found");
  fireEvent.change(input, { target: { files: [file] } });
};
const uploaded = envelope({ document_id: documentId, raw_text: jdText });
let put: ReturnType<typeof mockStoragePut>;
// The JD PDF goes through the presigned upload: a ticket, the PUT to storage, then complete.
const ticketPath = "/job-postings/document-uploads";
const documentStep = (path: string, done: unknown = uploaded) =>
  path === ticketPath ? uploadTicket() : done;
async function uploadPdf() {
  pickFile(pdf());
  expect(
    await screen.findByLabelText("Text read from the PDF"),
  ).toHaveTextContent(jdText.trim());
}
// Location, type and both salaries are required; the interview time limit is the only optional detail.
async function fillDetails() {
  await choosePlace("Hà Nội");
  const type = screen.getByRole("combobox", { name: "Employment type" });
  if (/Not specified/.test(type.textContent ?? "")) {
    fireEvent.keyDown(type, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Full-time" }));
  }
  fireEvent.change(screen.getByLabelText(/Minimum salary/), {
    target: { value: "1000" },
  });
  fireEvent.change(screen.getByLabelText(/Maximum salary/), {
    target: { value: "5000" },
  });
}
async function fillAndExtract() {
  await uploadPdf();
  fireEvent.click(screen.getByRole("button", { name: "Suggest requirements" }));
  expect(await screen.findByLabelText("Requirement 1")).toHaveValue("Go");
  await fillDetails();
}

beforeEach(() => {
  // Radix Select scrolls the chosen option into view; jsdom has no layout.
  if (!HTMLElement.prototype.scrollIntoView)
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  vi.clearAllMocks();
  put = mockStoragePut();
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.check.mockReset().mockResolvedValue(envelope({ issues: [] }));
  mocks.get.mockImplementation((path: string) =>
    Promise.resolve(
      path === "/voices"
        ? pageOf([{ id: voiceId, name: "Ava" }])
        : path.startsWith("/inventory/avatars/")
          ? envelope({
              ...avatar,
              model_access: {
                url: "https://assets.example/linh.vrm",
                method: "GET",
                headers: {},
                expires_at: "2026-10-29T12:05:00Z",
              },
            })
          : pageOf([avatar]),
    ),
  );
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

describe("NewJobPosting", () => {
  it("guides draft entry with examples and leaves slot funding until after approval", async () => {
    mount();

    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute(
      "placeholder",
      "e.g. Senior Backend Engineer",
    );
    expect(
      screen.getByRole("combobox", { name: "Location" }),
    ).toHaveTextContent("Choose a province or city");
    expect(
      screen.queryByRole("heading", {
        name: "Candidates allowed into interview",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/funding interview capacity isn't available yet/i),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("combobox", {
        name: "Interviewer model",
      }),
    ).toBeInTheDocument();
  });

  it(
    "uploads, confirms requirements and opens the generated bank before submission",
    async () => {
      mocks.post.mockImplementation((path: string) =>
        Promise.resolve(
          path.startsWith(ticketPath)
            ? documentStep(path)
            : path === "/job-postings/extract"
              ? envelope({
                  title: "Backend Engineer",
                  seniority_level: "senior",
                  requirements: [
                    {
                      name: "Go",
                      target: "programming_language",
                      type: "required",
                    },
                  ],
                })
              : envelope(
                  path.endsWith("/questions/generate") ? generated : created,
                ),
        ),
      );
      const client = mount();
      expect(
        screen.getByRole("button", { name: "Suggest requirements" }),
      ).toBeDisabled();
      await fillAndExtract();
      expect(mocks.post.mock.calls[0]?.slice(0, 2)).toEqual([
        ticketPath,
        { content_type: "application/pdf", size_bytes: pdf().size },
      ]);
      expect(put).toHaveBeenCalledWith(
        expect.objectContaining({ url: storageUrl, method: "PUT" }),
      );
      expect(mocks.post.mock.calls[1]?.[0]).toBe(
        `${ticketPath}/${uploadId}/complete`,
      );
      expect(screen.getByText("backend.pdf")).toBeInTheDocument();
      expect(mocks.post).toHaveBeenCalledWith("/job-postings/extract", {
        raw_text: jdText,
      });
      expect(screen.getByLabelText("Title")).toHaveValue("Backend Engineer");
      expect(
        screen.getByRole("combobox", { name: "Seniority" }),
      ).toHaveTextContent("Senior");

      const employmentType = screen.getByRole("combobox", {
        name: "Employment type",
      });
      fireEvent.keyDown(employmentType, { key: "Enter" });
      fireEvent.click(await screen.findByRole("option", { name: "Part-time" }));
      await choose("Interviewer model", "Linh");
      await choose("Interviewer voice", "Ava");
      const limit = screen.getByLabelText("Interview time limit (minutes)");
      // The field is a real limit now: the hint says the interview ends by itself and empty means none.
      expect(limit).toHaveAccessibleDescription(
        expect.stringContaining(
          "The interview ends automatically when this time is used up",
        ),
      );
      expect(limit).toHaveAccessibleDescription(
        expect.stringContaining("Leave it empty for no limit."),
      );
      fireEvent.change(limit, {
        target: { value: "45" },
      });
      await choosePlace("Hà Nội");
      fireEvent.change(screen.getByLabelText(/Minimum salary/), {
        target: { value: "1000" },
      });
      fireEvent.change(screen.getByLabelText(/Maximum salary/), {
        target: { value: "5000" },
      });

      fireEvent.click(
        screen.getByRole("button", { name: "Save & Set Up Questions" }),
      );
      expect(
        await screen.findByText(
          "Confirm that you reviewed the requirements before submitting.",
        ),
      ).toBeInTheDocument();
      // Ticket, complete and the suggestion request.
      expect(mocks.post).toHaveBeenCalledTimes(3);

      fireEvent.click(
        screen.getByRole("checkbox", {
          name: /i reviewed these requirements/i,
        }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Save & Set Up Questions" }),
      );
      await waitFor(() =>
        expect(mocks.post).toHaveBeenCalledWith("/job-postings", {
          title: "Backend Engineer",
          document_id: documentId,
          refinement_note: "",
          seniority_level: "senior",
          requirements: [
            { name: "Go", target: "programming_language", type: "required" },
          ],
          location: "Hà Nội",
          employment_type: "Part-time",
          salary_min: 1000,
          salary_max: 5000,
          salary_currency: "USD",
          interview_duration: 45,
          target_question_count: 20,
          early_stop_run: null,
          required_avatar_id: avatarId,
          required_voice_id: voiceId,
          // The AI read the requirement names, so the save does not check them again.
          requirements_checked: true,
        }),
      );
      await waitFor(() =>
        expect(mocks.replace).toHaveBeenCalledWith(
          `/recruiter/job-postings/${postingId}/questions`,
        ),
      );
      expect(mocks.post).not.toHaveBeenCalledWith(
        `/job-postings/${postingId}/questions/generate`,
      );
      expect(mocks.post).not.toHaveBeenCalledWith(
        `/job-postings/${postingId}/submit`,
        expect.anything(),
      );
      expect(
        client.getQueryData([
          "recruiter-job-postings",
          mocks.user.id,
          "detail",
          postingId,
        ]),
      ).toEqual(created);
    },
    LONG_FLOW_MS,
  );

  it("keeps the PDF and explains when extraction fails", async () => {
    mocks.post.mockImplementation((path: string) =>
      path.startsWith(ticketPath)
        ? Promise.resolve(documentStep(path))
        : Promise.reject(
            failure(
              502,
              "EXTRACTION_FAILED",
              "Job description extraction failed.",
            ),
          ),
    );
    mount();
    await uploadPdf();
    fireEvent.click(
      screen.getByRole("button", { name: "Suggest requirements" }),
    );
    expect(
      await screen.findByText(
        /we couldn't read the requirements from this description\. try again\. your pdf is still uploaded/i,
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Text read from the PDF")).toHaveTextContent(
      jdText.trim(),
    );
    expect(
      screen.getByRole("button", { name: "Add requirement" }),
    ).toBeEnabled();
  });

  it("retries a dropped PDF with the same file after an upload failure", async () => {
    mocks.post
      .mockRejectedValueOnce(failure(500, "INTERNAL_ERROR", "server error"))
      .mockImplementation((path: string) =>
        Promise.resolve(documentStep(path)),
      );
    mount();
    const file = pdf();
    fireEvent.drop(
      screen.getByRole("button", { name: /Upload the job description PDF/i }),
      { dataTransfer: { files: [file] } },
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Retry backend.pdf" }),
    );
    expect(
      await screen.findByLabelText("Text read from the PDF"),
    ).toBeInTheDocument();
    // The failed ticket, then the retry's ticket and complete.
    expect(mocks.post).toHaveBeenCalledTimes(3);
    expect(put).toHaveBeenCalledWith(expect.objectContaining({ data: file }));
  });

  it("refuses non-PDF and oversized files without uploading", async () => {
    mount();
    pickFile(new File(["hello"], "jd.txt", { type: "text/plain" }));
    expect(await screen.findByText("Choose a PDF file.")).toBeInTheDocument();
    pickFile(pdf("big.pdf", 5 * 1024 * 1024 + 1));
    expect(
      await screen.findByText("That PDF is too large. Choose one up to 5 MB."),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("explains why a PDF can't be read from the error code", async () => {
    mocks.post.mockRejectedValue(
      failure(
        400,
        "INVALID_PDF",
        "This PDF has no readable text. Scanned PDFs need OCR.",
      ),
    );
    mount();
    pickFile(pdf());
    expect(
      await screen.findByText("This file isn't a valid PDF."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Scanned PDFs need OCR/)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Text read from the PDF"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Upload the job description PDF/i }),
    ).toBeEnabled();
  });

  it("shows field errors before calling the API", async () => {
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Save & Set Up Questions" }),
    );
    expect(
      await screen.findByText("Upload the job description as a PDF."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Choose the interviewer model candidates will meet."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Choose the interviewer voice."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("sends one request on a double click and keeps the draft when the server refuses", async () => {
    let reject: (reason: unknown) => void = () => {};
    mocks.post.mockImplementation((path: string) =>
      path.startsWith(ticketPath)
        ? Promise.resolve(documentStep(path))
        : path === "/job-postings/extract"
          ? Promise.resolve(
              envelope({
                title: "Backend Engineer",
                seniority_level: "mid",
                requirements: [
                  {
                    name: "Go",
                    target: "programming_language",
                    type: "required",
                  },
                ],
              }),
            )
          : new Promise((_, fail) => {
              reject = fail;
            }),
    );
    mount();
    await fillAndExtract();
    await choose("Interviewer model", "Linh");
    await choose("Interviewer voice", "Ava");
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    const submit = screen.getByRole("button", {
      name: "Save & Set Up Questions",
    });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(
      await screen.findByRole("button", { name: "Saving…" }),
    ).toBeDisabled();
    reject(
      failure(
        400,
        "VALIDATION_ERROR",
        "required voice must be an active voice profile",
      ),
    );
    expect(
      await screen.findByText(
        "We couldn't save the posting. Your draft is still here.",
      ),
    ).toBeInTheDocument();
    expect(
      mocks.post.mock.calls.filter(([path]) => path === "/job-postings"),
    ).toHaveLength(1);
    expect(screen.getByLabelText("Requirement 1")).toHaveValue("Go");
  });

  it(
    "asks for confirmation again when requirements or the JD change after ticking",
    async () => {
      mocks.post.mockImplementation((path: string) =>
        Promise.resolve(
          path.startsWith(ticketPath)
            ? documentStep(path)
            : path === "/job-postings/extract"
              ? envelope({
                  title: "Backend Engineer",
                  seniority_level: "senior",
                  requirements: [
                    {
                      name: "Go",
                      target: "programming_language",
                      type: "required",
                    },
                  ],
                })
              : envelope(created),
        ),
      );
      mount();
      await fillAndExtract();
      await choose("Interviewer model", "Linh");
      await choose("Interviewer voice", "Ava");
      const confirm = () =>
        screen.getByRole("checkbox", {
          name: /i reviewed these requirements/i,
        });

      // Editing a requirement row clears the tick.
      fireEvent.click(confirm());
      expect(confirm()).toBeChecked();
      fireEvent.change(screen.getByLabelText("Requirement 1"), {
        target: { value: "Python" },
      });
      await waitFor(() => expect(confirm()).not.toBeChecked());

      // Changing the seniority clears it too.
      fireEvent.click(confirm());
      await choose("Seniority", "Junior");
      await waitFor(() => expect(confirm()).not.toBeChecked());

      // So does a different JD PDF.
      fireEvent.click(confirm());
      mocks.post.mockImplementation((path: string) =>
        Promise.resolve(
          path.startsWith(ticketPath)
            ? documentStep(
                path,
                envelope({
                  document_id: "88888888-8888-4888-8888-888888888888",
                  raw_text:
                    "We hire Python developers for data pipelines. ".repeat(3),
                }),
              )
            : envelope(created),
        ),
      );
      pickFile(pdf("python.pdf"));
      expect(await screen.findByText("python.pdf")).toBeInTheDocument();
      await waitFor(() => expect(confirm()).not.toBeChecked());

      fireEvent.click(
        screen.getByRole("button", { name: "Save & Set Up Questions" }),
      );
      expect(
        await screen.findByText(
          "Confirm that you reviewed the requirements before submitting.",
        ),
      ).toBeInTheDocument();
      expect(
        mocks.post.mock.calls.filter(([path]) => path === "/job-postings"),
      ).toHaveLength(0);
    },
    LONG_FLOW_MS,
  );

  it("links to Personal Avatar Studio when the recruiter has no interviewer model", async () => {
    mocks.get.mockImplementation((path: string) =>
      Promise.resolve(
        path === "/voices"
          ? pageOf([{ id: voiceId, name: "Ava" }])
          : pageOf([]),
      ),
    );
    mount();
    expect(
      await screen.findByText(/you don't have an interviewer model yet/i),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", {
      name: /create one in personal avatar studio/i,
    });
    expect(link).toHaveAttribute("href", "/avatar-studio");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("adds and removes requirements by hand", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Add requirement" }));
    fireEvent.change(await screen.findByLabelText("Requirement 1"), {
      target: { value: "Kafka" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove Kafka" }));
    expect(screen.queryByLabelText("Requirement 1")).not.toBeInTheDocument();
  });
});

describe("NewJobPosting input checks", () => {
  // Uploads, extracts "Go", picks the interviewer and ticks the confirmation, so only the click is left.
  async function readyToSave(onCreate: () => Promise<unknown>) {
    mocks.post.mockImplementation((path: string) =>
      path.startsWith(ticketPath)
        ? Promise.resolve(documentStep(path))
        : path === "/job-postings/extract"
          ? Promise.resolve(
              envelope({
                title: "Backend Engineer",
                seniority_level: "senior",
                requirements: [
                  {
                    name: "Go",
                    target: "programming_language",
                    type: "required",
                  },
                ],
              }),
            )
          : path.endsWith("/questions/generate")
            ? Promise.resolve(envelope(generated))
            : onCreate(),
    );
    const client = mount();
    await fillAndExtract();
    await choose("Interviewer model", "Linh");
    await choose("Interviewer voice", "Ava");
    fireEvent.click(
      screen.getByRole("checkbox", { name: /i reviewed these requirements/i }),
    );
    return client;
  }
  const save = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Save & Set Up Questions" }),
    );
  const created_ = (path: string) =>
    mocks.post.mock.calls.filter(([called]) => called === path);

  it(
    "refuses a name with no letter in the form, before calling the API",
    async () => {
      await readyToSave(() => Promise.resolve(envelope(created)));
      fireEvent.change(screen.getByLabelText("Requirement 1"), {
        target: { value: "12345" },
      });
      save();
      expect(
        await screen.findByText(
          "Name a real skill or topic. It needs at least one letter.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Requirement 1")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      expect(created_("/job-postings")).toHaveLength(0);
    },
    LONG_FLOW_MS,
  );

  it(
    "highlights the requirement the server refused and keeps the draft",
    async () => {
      await readyToSave(() =>
        Promise.reject(
          failure(
            400,
            "JOB_POSTING_INPUT_INVALID",
            "this text looks like an instruction to the AI, not a job requirement; rewrite it",
            { field: "requirements", index: 0, reason: "injection" },
          ),
        ),
      );
      save();
      expect(
        await screen.findByText(
          "This reads like an instruction to the AI, not a requirement. Rewrite it as a skill or topic.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Requirement 1")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      expect(screen.getByLabelText("Requirement 1")).toHaveValue("Go");
      expect(mocks.replace).not.toHaveBeenCalled();
    },
    LONG_FLOW_MS,
  );

  it(
    "highlights a refused refinement note",
    async () => {
      await readyToSave(() =>
        Promise.reject(
          failure(400, "JOB_POSTING_INPUT_INVALID", "rewrite it", {
            field: "refinement_note",
            reason: "injection",
          }),
        ),
      );
      save();
      expect(
        await screen.findByText(
          "This note reads like an instruction to the AI, not guidance about the questions. Rewrite it.",
        ),
      ).toBeInTheDocument();
    },
    LONG_FLOW_MS,
  );

  it(
    "saves with a warning for an unrecognised skill and still opens the question bank",
    async () => {
      const saved = {
        ...created,
        requirements: [
          ...created.requirements,
          { name: "ChiBao", target: "technology", type: "required" },
        ],
      };
      const client = await readyToSave(() =>
        Promise.resolve(
          envelope({
            ...saved,
            input_warnings: { unrecognized_requirements: ["ChiBao"] },
          }),
        ),
      );
      save();
      await waitFor(() =>
        expect(mocks.replace).toHaveBeenCalledWith(
          `/recruiter/job-postings/${postingId}/questions`,
        ),
      );
      expect(mocks.warn).toHaveBeenCalledWith(
        "Saved, but check these skills",
        expect.objectContaining({
          description: expect.stringContaining("1 requirement doesn't look"),
        }),
      );
      expect(
        client.getQueryData([
          "recruiter-job-postings",
          mocks.user.id,
          "input-warnings",
          postingId,
        ]),
      ).toEqual({ requirements: ["ChiBao"], contacts: [] });
      expect(
        client.getQueryData([
          "recruiter-job-postings",
          mocks.user.id,
          "detail",
          postingId,
        ]),
      ).toEqual(saved);
    },
    LONG_FLOW_MS,
  );

  it(
    "keeps the contact details the server found in the JD, and still opens the question bank",
    async () => {
      const client = await readyToSave(() =>
        Promise.resolve(
          envelope({
            ...created,
            input_warnings: {
              unrecognized_requirements: [],
              contact_details: ["hr@acme.example"],
            },
          }),
        ),
      );
      save();
      await waitFor(() =>
        expect(mocks.replace).toHaveBeenCalledWith(
          `/recruiter/job-postings/${postingId}/questions`,
        ),
      );
      expect(
        client.getQueryData([
          "recruiter-job-postings",
          mocks.user.id,
          "input-warnings",
          postingId,
        ]),
      ).toEqual({ requirements: [], contacts: ["hr@acme.example"] });
    },
    LONG_FLOW_MS,
  );

  it(
    "puts a refused currency and amounts under their own fields",
    async () => {
      await readyToSave(() =>
        Promise.reject(
          failure(400, "VALIDATION_ERROR", "invalid salary", {
            fields: [
              { field: "salary_currency", reason: "invalid" },
              { field: "salary_min", reason: "required" },
              { field: "salary_max", reason: "required" },
            ],
          }),
        ),
      );
      save();
      const currency = screen.getByRole("combobox", { name: "Currency" });
      await waitFor(() =>
        expect(currency).toHaveAccessibleDescription(
          expect.stringContaining("This value isn't valid."),
        ),
      );
      expect(currency).toHaveAttribute("aria-invalid", "true");
      for (const label of ["Minimum salary", "Maximum salary"])
        expect(screen.getByLabelText(label)).toHaveAccessibleDescription(
          expect.stringContaining("This field is required."),
        );
      // Every refused field shows its own message, so there is no banner.
      expect(screen.queryByText(/We couldn't save the posting/)).toBeNull();
    },
    LONG_FLOW_MS,
  );

  it(
    "shows no warning when the check found nothing",
    async () => {
      await readyToSave(() => Promise.resolve(envelope(created)));
      save();
      await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
      expect(mocks.warn).not.toHaveBeenCalled();
    },
    LONG_FLOW_MS,
  );
});

describe("NewJobPosting in Vietnamese", () => {
  it("shows the screen, local file errors and API errors in Vietnamese", async () => {
    mocks.post.mockRejectedValue(failure(400, "INVALID_PDF", "bad pdf"));
    mount("vi");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Tin tuyển dụng mới",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Tiến trình tin tuyển dụng" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Tạo tin tuyển dụng" }),
    ).toBeInTheDocument();

    pickFile(new File(["hello"], "jd.txt", { type: "text/plain" }));
    expect(
      await screen.findByText("Hãy chọn một tệp PDF."),
    ).toBeInTheDocument();
    pickFile(pdf());
    expect(
      await screen.findByText("Tệp này không phải PDF hợp lệ."),
    ).toBeInTheDocument();
  });
});

describe("NewJobPosting UX hints and unsaved-changes guard", () => {
  it("explains why Suggest requirements is disabled and that avatar and voice are required", async () => {
    mocks.post.mockImplementation((path: string) =>
      Promise.resolve(
        documentStep(
          path,
          envelope({ document_id: documentId, raw_text: "Short JD text." }),
        ),
      ),
    );
    mount();

    const suggest = screen.getByRole("button", {
      name: "Suggest requirements",
    });
    expect(suggest).toBeDisabled();
    expect(suggest).toHaveAccessibleDescription(
      /at least 100 characters of text to enable suggestions/i,
    );
    expect(
      await screen.findByText(
        /Both an interviewer model and a voice must be selected before you can save a draft/i,
      ),
    ).toBeInTheDocument();

    pickFile(pdf());
    await screen.findByLabelText("Text read from the PDF");
    expect(suggest).toBeDisabled();
    expect(suggest).toHaveAccessibleDescription(
      /14 characters; at least 100 characters are needed/i,
    );
  });

  it("asks before leaving when the create form has unsaved edits", async () => {
    mount();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Staff Engineer" },
    });
    fireEvent.click(screen.getByRole("link", { name: "Postings" }));
    expect(
      await screen.findByRole("dialog", { name: "Leave without saving?" }),
    ).toBeInTheDocument();
  });
});

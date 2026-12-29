import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { useForm } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  DraftCheckDialog,
  DraftRemarksNotice,
  draftIssueField,
  useDraftCheck,
} from "@/features/recruiter/job-postings/components/draft-check";
import {
  emptyPostingValues,
  type DraftIssue,
  type PostingValues,
} from "@/features/recruiter/job-postings/schemas/job-posting-schema";

const mocks = vi.hoisted(() => ({ post: vi.fn(), warn: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));
vi.mock("goey-toast", () => ({ gooeyToast: { warning: mocks.warn } }));

const values: PostingValues = {
  ...emptyPostingValues,
  title: "Backend Engineer",
  seniority_level: "intern",
  requirements: [
    { name: "Go", target: "programming_language", type: "required" },
    { name: "asdf", target: "tool", type: "required" },
  ],
  raw_text: "We build Go services. ".repeat(6),
  location: "Remote",
  employment_type: "Full-time",
  salary_min: "1000",
  salary_max: "2000",
};
const issues: DraftIssue[] = [
  { field: "seniority_level", jd_level: "senior", jd_value: "5 năm" },
  {
    field: "requirement",
    requirement: "asdf",
    reason: "Không phải kỹ năng.",
    suggestion: "Xóa yêu cầu này.",
  },
  { field: "location", jd_value: "Hà Nội" },
  { field: "salary", jd_value: "3000 USD" },
  { field: "employment_type" },
];
const answer = (found: DraftIssue[]) => ({
  data: { success: true, data: { issues: found } },
});
const failure = (status: number) =>
  new AxiosError("failure", "ERR", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code: "X", message: "secret" } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });

const save = vi.fn();
const back = vi.fn();
function Form({ relevant = () => true }: { relevant?: () => boolean }) {
  const form = useForm<PostingValues>({ defaultValues: values });
  const check = useDraftCheck(relevant);
  return (
    <>
      <button
        onClick={() => check.run(form.getValues(), (checked) => save(checked))}
      >
        Save
      </button>
      <button
        onClick={() => {
          form.setValue("location", "Hà Nội");
          form.setValue("requirements", [values.requirements[0]]);
        }}
      >
        Fix two
      </button>
      {check.checking && <p>checking</p>}
      {check.unanswered && (
        <DraftRemarksNotice remarks={check.unanswered} control={form.control} />
      )}
      <DraftCheckDialog
        open={check.open}
        remarks={check.remarks}
        onBack={check.goBack}
        onBackFocus={() => back(check.unanswered?.issues.length)}
        onContinue={check.continueAnyway}
      />
    </>
  );
}
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name, hidden: true }));
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.post.mockReset().mockResolvedValue(answer(issues));
});

describe("the AI check before a save", () => {
  it("saves at once when the AI finds nothing, and asks only once about the same input", async () => {
    mocks.post.mockResolvedValue(answer([]));
    renderWithIntl(<Form />, { locale: "vi" });
    await press("Save");
    await press("Save");
    expect(save.mock.calls).toEqual([[true], [true]]);
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.post).toHaveBeenCalledWith(
      "/job-postings/check-draft",
      expect.objectContaining({
        title: "Backend Engineer",
        salary_min: 1000,
        raw_text: values.raw_text,
      }),
      expect.objectContaining({ params: { language: "vi" } }),
    );
    expect(mocks.post.mock.calls[0]?.[1]).not.toHaveProperty("document_id");
  });

  it("shows what to look at, and saves only after the Recruiter continues", async () => {
    renderWithIntl(<Form />, { locale: "vi" });
    await press("Save");
    const dialog = await screen.findByRole("dialog", {
      name: "Xem lại 5 mục trước khi lưu",
    });
    for (const text of [
      "Thực tập sinh",
      "JD mô tả cấp bậc Senior: “5 năm”.",
      "asdf",
      "Không phải kỹ năng.",
      "Xóa yêu cầu này.",
      "Làm việc từ xa",
      "JD ghi “Hà Nội”.",
      "1.000 – 2.000\u00a0USD",
      "JD ghi “3000 USD”.",
      // The AI gave no exact quote for the employment type.
      "Khác với nội dung trong JD.",
    ])
      expect(dialog).toHaveTextContent(text.replace("\u00a0", " "));
    expect(save).not.toHaveBeenCalled();
    await press("Vẫn tiếp tục");
    expect(save.mock.calls).toEqual([[true]]);
    // A save that failed afterwards can be repeated without answering the same remarks again.
    await press("Save");
    expect(save).toHaveBeenCalledTimes(2);
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("keeps the remarks beside the form after going back, until their fields change", async () => {
    renderWithIntl(<Form />);
    await press("Save");
    await press("Go back and edit");
    await waitFor(() => expect(back).toHaveBeenCalledWith(5));
    expect(save).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", {
        name: "Review 5 items before saving",
      }),
    ).toBeInTheDocument();
    // Unchanged input: the same remarks, without another request.
    await press("Save");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledTimes(1);
    await press("Go back and edit");
    await press("Fix two");
    expect(
      await screen.findByRole("heading", {
        name: "Review 3 items before saving",
      }),
    ).toBeInTheDocument();
    mocks.post.mockResolvedValue(answer([]));
    await press("Save");
    expect(mocks.post).toHaveBeenCalledTimes(2);
    expect(save.mock.calls).toEqual([[true]]);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("saves with a notice when the AI gives no answer", async () => {
    mocks.post.mockRejectedValue(failure(503));
    renderWithIntl(<Form />);
    await press("Save");
    expect(save.mock.calls).toEqual([[false]]);
    expect(mocks.warn).toHaveBeenCalledWith(
      "AI could not check this posting",
      expect.anything(),
    );
    // Refused input is the save's to report, under its field.
    mocks.warn.mockClear();
    mocks.post.mockRejectedValue(failure(400));
    await press("Save");
    expect(save).toHaveBeenCalledTimes(2);
    expect(mocks.warn).not.toHaveBeenCalled();
  });

  it("sends one request while a check is running, and none of its results after leaving", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.post.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = renderWithIntl(<Form />);
    await press("Save");
    await press("Save");
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(screen.getByText("checking")).toBeInTheDocument();
    const signal = mocks.post.mock.calls[0]?.[2].signal as AbortSignal;
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => finish(answer([])));
    expect(save).not.toHaveBeenCalled();
  });

  it("leaves out remarks about fields that cannot be changed", async () => {
    renderWithIntl(<Form relevant={() => false} />);
    await press("Save");
    expect(save.mock.calls).toEqual([[true]]);
  });

  it("names the level of the JD when the AI gave no exact quote", async () => {
    mocks.post.mockResolvedValue(
      answer([{ field: "seniority_level", jd_level: "senior" }]),
    );
    renderWithIntl(<Form />);
    await press("Save");
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "The JD describes a Senior role.",
    );
  });

  it("knows the form field of each remark", () => {
    expect(issues.map((issue) => draftIssueField(issue, values))).toEqual([
      "seniority_level",
      "requirements.1.name",
      "location",
      "salary_min",
      "employment_type",
    ]);
  });
});

describe("DraftCheckDialog actions", () => {
  it("offers to remove or keep a requirement and the note, and nothing for other fields", () => {
    const onRemove = vi.fn();
    const onKeep = vi.fn();
    const found: DraftIssue[] = [
      { field: "requirement", requirement: "asdf", reason: "Not a skill." },
      { field: "refinement_note", reason: "It asks for marks." },
      { field: "location", jd_value: "Hà Nội" },
    ];
    renderWithIntl(
      <DraftCheckDialog
        open
        remarks={{ key: "k", values, issues: found }}
        onBack={vi.fn()}
        onBackFocus={vi.fn()}
        onContinue={vi.fn()}
        onRemove={onRemove}
        onKeep={onKeep}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Remove this requirement" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear the note" }));
    expect(onRemove.mock.calls).toEqual([[found[0]], [found[1]]]);
    const keep = screen.getAllByRole("button", { name: "Keep it" });
    expect(keep).toHaveLength(2);
    fireEvent.click(keep[1]);
    expect(onKeep).toHaveBeenCalledWith(found[1]);
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "What you keep is used to generate the interview questions.",
    );
  });
});

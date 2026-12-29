import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  skipToken,
  useQuery,
} from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import { moderationKeys } from "@/features/admin/moderation/api/moderation";
import { AIReviewPanel } from "@/features/admin/moderation/components/ai-review-panel";
import type {
  AIReviewSummary,
  ReviewPosting,
} from "@/features/admin/moderation/schemas/moderation-schema";
import { aiReview } from "../ai-review-fixture";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  user: { id: "11111111-1111-4111-8111-111111111111", role: "admin" as const },
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));

const id = "33333333-3333-4333-8333-333333333333";
const key = moderationKeys.detail(mocks.user.id, id);
type Posting = Pick<ReviewPosting, "id" | "ai_review">;

// Reads the posting from the cache, as the review screen does.
function CachedPanel() {
  const { data } = useQuery<Posting>({
    queryKey: key,
    queryFn: skipToken,
  });
  return data ? <AIReviewPanel posting={data} /> : null;
}
function mount(stored: AIReviewSummary | null, locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  client.setQueryData<Posting>(key, { id, ai_review: stored });
  const show = () =>
    renderWithIntl(
      <QueryClientProvider client={client}>
        <CachedPanel />
      </QueryClientProvider>,
      { locale },
    );
  return { client, show, ...show() };
}
const envelope = (data: unknown) => ({ data: { success: true, data } });
function failure(status: number, code: string) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message: "backend english" } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}
const rules = (name = "Rules to look at") =>
  within(screen.getByRole("list", { name })).getAllByRole("listitem");

beforeEach(() => {
  mocks.post.mockReset();
});

describe("AIReviewPanel without a review", () => {
  it("offers a run, says that AI only advises and links to the policy", () => {
    mount(null);
    expect(screen.getByRole("button", { name: "Run AI review" })).toBeEnabled();
    expect(screen.getByText(/It only advises; you decide/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Job Posting Policy/ }),
    ).toHaveAttribute("href", "/posting-policy");
    expect(screen.queryByText("Rules to look at")).not.toBeInTheDocument();
  });

  it.each(["en", "vi"] as const)(
    "asks for the review in the interface language (%s), without a client-side timeout",
    async (locale) => {
      mocks.post.mockResolvedValue(envelope(aiReview()));
      mount(null, locale);
      fireEvent.click(screen.getByRole("button"));
      await waitFor(() =>
        expect(mocks.post).toHaveBeenCalledExactlyOnceWith(
          `/admin/job-postings/${id}/ai-review`,
          undefined,
          { params: { language: locale } },
        ),
      );
    },
  );

  it("says how long a run can take, then stores the result with the posting", async () => {
    let finish: (response: unknown) => void = () => {};
    mocks.post.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { client, show, unmount } = mount(null);
    fireEvent.click(screen.getByRole("button", { name: "Run AI review" }));
    expect(
      await screen.findByRole("button", { name: "Checking the posting…" }),
    ).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      /can take up to a minute or so.*decide in the meantime/,
    );

    // Leaving the page and coming back does not offer a second run while the first one is going.
    unmount();
    show();
    expect(
      screen.getByRole("button", { name: "Checking the posting…" }),
    ).toBeDisabled();

    const review = aiReview({
      checks: { "JP-09": { status: "warning", suggestion: "Fresh result." } },
    });
    finish(envelope(review));
    expect(await screen.findByText("Fresh result.")).toBeInTheDocument();
    expect(client.getQueryData<Posting>(key)?.ai_review).toEqual(review);
    expect(
      await screen.findByRole("button", { name: "Run again" }),
    ).toBeEnabled();
  });

  it("announces a finished run", async () => {
    mocks.post.mockResolvedValue(envelope(aiReview()));
    mount(null);
    fireEvent.click(screen.getByRole("button", { name: "Run AI review" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "The AI review is ready.",
      ),
    );
  });
});

describe("AIReviewPanel after a failure", () => {
  it("says the rules were not checked and that the Admin can still decide", async () => {
    mocks.post.mockRejectedValue(failure(500, "INTERNAL_ERROR"));
    mount(null);
    fireEvent.click(screen.getByRole("button", { name: "Run AI review" }));
    const status = await screen.findByText(
      "The AI review isn't available right now.",
    );
    expect(status).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      /not checked by AI.*still review the posting yourself and decide/,
    );
    expect(screen.queryByText("backend english")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run AI review" })).toBeEnabled();
  });

  it("keeps the earlier result in view and says so, in Vietnamese", async () => {
    mocks.post.mockRejectedValue(failure(500, "INTERNAL_ERROR"));
    mount(
      aiReview({
        checks: {
          "JP-09": { status: "warning", suggestion: "Earlier result." },
        },
      }),
      "vi",
    );
    fireEvent.click(screen.getByRole("button", { name: "Chạy lại" }));
    expect(
      await screen.findByText("Hiện chưa chạy được đánh giá AI."),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Kết quả bên dưới là của lần chạy trước. Bạn vẫn có thể quyết định.",
    );
    expect(screen.getByText("Earlier result.")).toBeInTheDocument();
  });
});

describe("AIReviewPanel with a stored review", () => {
  it("shows the findings without a new run and without a summary box", () => {
    mount(aiReview({ recommendation: "reject_recommended" }));
    expect(mocks.post).not.toHaveBeenCalled();
    expect(screen.queryByText("Changes recommended")).not.toBeInTheDocument();
    expect(
      screen.queryByText("The posting needs a second look."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Checked on/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run again" })).toBeEnabled();
  });

  it("lists each item that needs a look and counts the ones that match", () => {
    mount({
      ...aiReview(),
      item_checks: [
        { kind: "requirement", label: "Go", verdict: "supported" },
        {
          kind: "requirement",
          label: "Photoshop",
          verdict: "not_in_jd",
          reason: "The JD is about Go.",
        },
        { kind: "refinement_note", verdict: "unclear", quote: "asdf" },
        {
          kind: "answer",
          number: 2,
          label: "How do you cancel a query?",
          verdict: "contradicts_jd",
          quote: "no context",
          jd_quote: "use context",
        },
      ],
      missing_requirements: ["PostgreSQL"],
    });
    const requirements = screen.getByRole("list", { name: "Requirements" });
    expect(requirements).toHaveTextContent("Photoshop");
    expect(requirements).toHaveTextContent("Not in the JD");
    expect(requirements).not.toHaveTextContent("Matches");
    expect(
      screen.getByText("1 item matches the JD and the policy"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Refinement note" }),
    ).toHaveTextContent("Unclear");
    const questions = screen.getByRole("list", { name: "Questions" });
    expect(questions).toHaveTextContent("Reference answer of question 2");
    expect(questions).toHaveTextContent("The JD says “use context”");
    expect(
      screen.getByRole("list", { name: "Missing from the posting" }),
    ).toHaveTextContent("PostgreSQL");
  });

  it("lists the problems first, each with its rule, severity, result, quote and suggestion", () => {
    mount(
      aiReview({
        checks: {
          "JP-06": { status: "insufficient_data" },
          "JP-09": { status: "warning", suggestion: "Describe the duties." },
          "JP-10": {
            status: "violation",
            evidence: "Gửi CV về hr@example.com",
            suggestion: "Remove the email address.",
          },
        },
      }),
    );
    const items = rules();
    expect(items).toHaveLength(3);
    const [contact, detail, employer] = items.map((item) => within(item));
    expect(contact.getByText("JP-10")).toBeInTheDocument();
    expect(contact.getByText("Must fix")).toBeInTheDocument();
    expect(contact.getByText("Violation")).toBeInTheDocument();
    expect(
      contact.getByRole("link", { name: /^No contact details/ }),
    ).toHaveAttribute("href", "/posting-policy#jp-10");
    expect(contact.getByText("“Gửi CV về hr@example.com”")).toBeInTheDocument();
    expect(contact.getByText("Remove the email address.")).toBeInTheDocument();
    expect(detail.getByText("Take a look")).toBeInTheDocument();
    expect(employer.getByText("Not enough information")).toBeInTheDocument();
  });

  it("shows a quote as plain text, whatever it holds", () => {
    const evidence =
      "<b>Apply</b> at https://example.com/form or **hr@example.com**";
    mount(aiReview({ checks: { "JP-10": { status: "violation", evidence } } }));
    const quote = screen.getByText(`“${evidence}”`);
    expect(quote.childElementCount).toBe(0);
    expect(within(rules()[0]).getAllByRole("link")).toHaveLength(1);
  });

  it("shows a violation without a quote, since something missing has none", () => {
    mount(
      aiReview({
        checks: {
          "JP-08": { status: "violation", suggestion: "Add the salary range." },
        },
      }),
    );
    const item = within(rules()[0]);
    expect(item.getByText("Violation")).toBeInTheDocument();
    expect(item.getByText("Add the salary range.")).toBeInTheDocument();
    expect(item.queryByText("Quote")).not.toBeInTheDocument();
    expect(screen.queryByText("“”")).not.toBeInTheDocument();
  });

  it("folds the passed rules into one line that opens", () => {
    mount(
      aiReview({
        checks: {
          "JP-08": { status: "violation" },
          "JP-10": { status: "warning" },
          "JP-13": { status: "unchecked" },
        },
      }),
      "vi",
    );
    const passed = screen.getByRole("button", { name: "12 quy tắc đạt" });
    expect(passed).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("JP-01")).not.toBeInTheDocument();
    fireEvent.click(passed);
    expect(passed).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("JP-01")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Việc làm có thật và đang tuyển/ }),
    ).toBeInTheDocument();
  });

  it("says plainly that nothing needs a look when every rule passes", () => {
    mount(aiReview({ recommendation: "approve_recommended" }));
    expect(
      screen.getByText("AI found nothing to look at."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "15 rules passed" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Check these yourself")).not.toBeInTheDocument();
  });

  it("tells the Admin what AI did not cover: the rest of a long JD and the unchecked rules", () => {
    mount(
      aiReview({
        jd_truncated: true,
        checks: {
          "JP-11": { status: "unchecked" },
          "JP-12": { status: "unchecked" },
        },
      }),
    );
    expect(screen.getByText("Check these yourself")).toBeInTheDocument();
    expect(
      screen.getByText(/JD is longer than the part AI read/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("AI has no result for 2 rules: JP-11 and JP-12."),
    ).toBeInTheDocument();
    expect(within(rules()[0]).getByText("Not checked")).toBeInTheDocument();
  });

  it("shows a rule and a field this build does not know without breaking", () => {
    mount(
      aiReview({
        policy_checks: [
          {
            rule_id: "JP-99",
            severity: null,
            status: "unchecked",
            evidence: "",
            suggestion: "",
          },
        ],
        field_comparison: [
          {
            field: "work_mode",
            posting_value: "Remote",
            jd_value: "",
            result: "unchecked",
          },
        ],
      }),
    );
    expect(within(rules()[0]).getByText("JP-99")).toBeInTheDocument();
    expect(within(rules()[0]).queryByRole("link")).not.toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "work mode" }),
    ).toBeInTheDocument();
  });

  it("shows a review written in the other language as it was stored", () => {
    mount(
      aiReview({
        language: "vi",
        checks: {
          "JP-08": { status: "violation", suggestion: "Ghi rõ khoảng lương." },
        },
      }),
    );
    expect(screen.getByText("Ghi rõ khoảng lương.")).toHaveAttribute(
      "lang",
      "vi",
    );
    expect(screen.getByText("Violation")).toBeInTheDocument();
  });
});

describe("AIReviewPanel comparison", () => {
  const review = aiReview({
    fields: {
      title: { result: "mismatch", posting_value: "Go Dev", jd_value: "Java" },
      seniority_level: { result: "not_in_jd", jd_value: "" },
      salary: {
        result: "different_currency",
        posting_value: "20000000 - 30000000 VND",
        jd_value: "1,000 - 2,000 USD",
      },
      location: { result: "unchecked", posting_value: "", jd_value: "" },
    },
  });
  const row = (name: string) =>
    within(screen.getByRole("row", { name: new RegExp(`^${name}`) }));

  it("sets each field of the posting beside the JD, with the result in words", () => {
    mount(review);
    const table = screen.getByRole("table", {
      name: "The posting compared with the JD",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Detail", "Result", "Posting", "JD"]);
    expect(within(table).getAllByRole("rowheader")).toHaveLength(6);
    expect(row("Job title").getByText("Different")).toBeInTheDocument();
    expect(row("Job title").getByText("Go Dev")).toBeInTheDocument();
    expect(row("Job title").getByText("Java")).toBeInTheDocument();
    expect(row("Seniority").getByText("Not in the JD")).toBeInTheDocument();
    expect(row("Location").getByText("Not checked")).toBeInTheDocument();
    expect(row("Location").getByText("Not set")).toBeInTheDocument();
    expect(row("Company").getByText("Match")).toBeInTheDocument();
  });

  it("groups the digits of the posting's salary and never converts the JD's", () => {
    mount(review, "vi");
    expect(row("Mức lương").getByText("Khác loại tiền")).toBeInTheDocument();
    expect(
      row("Mức lương").getByText("20.000.000 - 30.000.000 VND"),
    ).toBeInTheDocument();
    expect(row("Mức lương").getByText("1,000 - 2,000 USD")).toBeInTheDocument();
  });

  it("puts a stored level and job type into the reader's words, and keeps a JD's own wording", () => {
    mount(
      aiReview({
        fields: {
          seniority_level: {
            result: "match",
            posting_value: "mid",
            jd_value: "mid",
          },
          employment_type: {
            result: "mismatch",
            posting_value: "full_time",
            jd_value: "Theo ca, 6 tháng",
          },
        },
      }),
      "vi",
    );
    expect(row("Cấp bậc").getAllByText("Middle")).toHaveLength(2);
    expect(
      row("Loại hình công việc").getByText("Toàn thời gian"),
    ).toBeInTheDocument();
    expect(
      row("Loại hình công việc").getByText("Theo ca, 6 tháng"),
    ).toBeInTheDocument();
  });
});

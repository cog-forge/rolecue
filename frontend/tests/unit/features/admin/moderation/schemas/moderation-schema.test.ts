import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { messagesFor } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import {
  aiReviewSummaryEnvelopeSchema,
  createRejectFormSchema,
  postingPageEnvelopeSchema,
  reviewPostingEnvelopeSchema,
} from "@/features/admin/moderation/schemas/moderation-schema";
import { aiReview } from "../ai-review-fixture";

const rejectSchema = (locale: AppLocale = "en") =>
  createRejectFormSchema(
    createTranslator({
      locale,
      messages: messagesFor(locale),
      namespace: "admin.moderation.validation",
    }),
    ({ rule_ids, reject_reason }) => ({
      rule_ids: rule_ids ?? ["JP-08"],
      reject_reason: reject_reason ?? "JP-08: Add the salary range.",
    }),
  );

const recruiter = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Rec Ruiter",
  email: "rec@example.com",
};
const review = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Go Backend Engineer",
  status: "pending",
  reject_reason: null,
  recruiter,
  location: null,
  employment_type: null,
  salary_min: null,
  salary_max: null,
  salary_currency: "USD",
  interview_slot: null,
  interview_duration: null,
  required_avatar: null,
  required_voice: { id: "44444444-4444-4444-8444-444444444444", name: "Ava" },
  created_at: "2026-10-12T08:00:00Z",
  content_path: "https://files.example.com/jd/go.pdf",
  document_url: null,
  document_expires_at: null,
  raw_text: null,
  review_submitted: true,
  core_question_count: 50,
};

describe("moderation wire schemas", () => {
  it("parses the queue page and the review posting", () => {
    expect(
      postingPageEnvelopeSchema.safeParse({
        success: true,
        data: {
          items: [
            {
              id: review.id,
              title: review.title,
              status: "pending",
              recruiter,
              created_at: "2026-10-12T08:00:00.123456789Z",
            },
          ],
          pagination: { limit: 20, offset: 0, total: 1 },
        },
      }).success,
    ).toBe(true);
    expect(
      reviewPostingEnvelopeSchema.safeParse({ success: true, data: review })
        .success,
    ).toBe(true);
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: {
          ...review,
          content_path: "job-descriptions/a.txt",
          raw_text: "JD text",
        },
      }).success,
    ).toBe(true);
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: {
          ...review,
          content_path: "0b6c3a52-6a3d-4b7e-9d55-8c1f2a3b4c5d",
          document_url:
            "https://storage.example.com/role-cue/key?X-Amz-Signature=s",
          document_expires_at: "2026-10-17T08:15:00Z",
          raw_text: "JD text",
        },
      }).success,
    ).toBe(true);
    // Only a web link is embedded.
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: { ...review, document_url: "javascript:alert(1)" },
      }).success,
    ).toBe(false);
  });

  it("rejects contract drift", () => {
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: { ...review, status: "archived" },
      }).success,
    ).toBe(false);
    const { content_path: _unused, ...withoutPath } = review;
    void _unused;
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: withoutPath,
      }).success,
    ).toBe(false);
    const { raw_text: _noText, ...withoutText } = review;
    void _noText;
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: withoutText,
      }).success,
    ).toBe(false);
    expect(
      reviewPostingEnvelopeSchema.safeParse({ success: false, data: review })
        .success,
    ).toBe(false);
  });
});

describe("AI review", () => {
  const parse = (ai_review: unknown) =>
    reviewPostingEnvelopeSchema.parse({
      success: true,
      data: { ...review, ai_review },
    }).data.ai_review;

  it("reads the stored review and the response of a run the same way", () => {
    const stored = aiReview({
      checks: {
        "JP-08": { status: "violation", evidence: "Lương thỏa thuận" },
      },
    });
    expect(parse(stored)).toEqual(stored);
    expect(
      aiReviewSummaryEnvelopeSchema.parse({ success: true, data: stored }).data,
    ).toEqual(stored);
  });

  it("turns values this build does not know into neutral ones, never into a pass", () => {
    const newer = aiReview();
    const parsed = parse({
      ...newer,
      recommendation: "escalate",
      policy_checks: [
        { ...newer.policy_checks[0], severity: "fatal", status: "disputed" },
      ],
      field_comparison: [{ ...newer.field_comparison[0], result: "similar" }],
    });
    expect(parsed?.recommendation).toBe("needs_review");
    expect(parsed?.policy_checks[0]).toMatchObject({
      severity: null,
      status: "unchecked",
    });
    expect(parsed?.field_comparison[0].result).toBe("unchecked");
  });

  it("counts a missing or unreadable review as none, so the posting still opens", () => {
    expect(parse(null)).toBeNull();
    expect(parse(undefined)).toBeNull();
    expect(parse({ consistency: { status: "pass" } })).toBeNull();
    expect(
      reviewPostingEnvelopeSchema.parse({ success: true, data: review }).data
        .ai_review,
    ).toBeNull();
  });
});

describe("policy fields of the posting", () => {
  it("reads the cited rules and the recruiter's agreement", () => {
    const { data } = reviewPostingEnvelopeSchema.parse({
      success: true,
      data: {
        ...review,
        reject_rule_ids: [],
        last_reject_rule_ids: ["JP-08"],
        policy_accepted_version: "1.0",
        policy_accepted_at: "2026-12-25T08:00:00.123456Z",
      },
    });
    expect(data.last_reject_rule_ids).toEqual(["JP-08"]);
    expect(data.policy_accepted_version).toBe("1.0");
    expect(
      reviewPostingEnvelopeSchema.safeParse({
        success: true,
        data: {
          ...review,
          policy_accepted_version: null,
          policy_accepted_at: null,
        },
      }).success,
    ).toBe(true);
  });
});

describe("reject form", () => {
  const parse = (reason: string, locale?: AppLocale) =>
    rejectSchema(locale).safeParse({
      rule_ids: ["JP-08"],
      reject_reason: reason,
    });
  const ok = (reason: string) => parse(reason).success;
  const messageFor = (reason: string, locale: AppLocale) =>
    parse(reason, locale).error?.issues[0]?.message;

  it("needs at least one rule and names both controls when both are missing", () => {
    const issues = (locale: AppLocale) =>
      rejectSchema(locale)
        .safeParse({ rule_ids: [], reject_reason: "" })
        .error?.issues.map(({ path, message }) => [path[0], message]);
    expect(issues("en")).toEqual([
      ["rule_ids", "Choose at least one rule this posting breaks."],
      ["reject_reason", "Tell the recruiter why this posting is rejected."],
    ]);
    expect(issues("vi")?.[0]).toEqual([
      "rule_ids",
      "Hãy chọn ít nhất một quy tắc mà tin này vi phạm.",
    ]);
  });

  it("checks and returns the completed values of an untouched form", () => {
    expect(
      rejectSchema().parse({ rule_ids: null, reject_reason: null }),
    ).toEqual({
      rule_ids: ["JP-08"],
      reject_reason: "JP-08: Add the salary range.",
    });
  });

  it("requires a non-blank reason", () => {
    expect(ok("")).toBe(false);
    expect(ok("   ")).toBe(false);
    expect(ok("Salary range is missing")).toBe(true);
  });

  it("counts Unicode code points like Go, after trimming", () => {
    expect(ok("界".repeat(1000))).toBe(true);
    expect(ok(` ${"界".repeat(1000)} `)).toBe(true);
    expect(ok("界".repeat(1001))).toBe(false);
  });

  it("rejects NUL characters", () => {
    expect(ok("bad\u0000reason")).toBe(false);
  });

  it("explains each failure in English", () => {
    expect(messageFor("  ", "en")).toBe(
      "Tell the recruiter why this posting is rejected.",
    );
    expect(messageFor("a".repeat(1001), "en")).toBe(
      "Keep the reason to 1,000 characters or fewer.",
    );
    expect(messageFor("bad\u0000reason", "en")).toBe(
      "Remove the unsupported characters from the reason.",
    );
  });

  it("explains each failure in Vietnamese with the locale's number format", () => {
    expect(messageFor("  ", "vi")).toBe(
      "Hãy cho nhà tuyển dụng biết vì sao tin tuyển dụng này bị từ chối.",
    );
    expect(messageFor("a".repeat(1001), "vi")).toBe(
      "Lý do tối đa 1.000 ký tự.",
    );
    expect(messageFor("bad\u0000reason", "vi")).toBe(
      "Hãy xóa các ký tự không được hỗ trợ khỏi lý do.",
    );
  });
});

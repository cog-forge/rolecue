import { describe, expect, it } from "vitest";
import {
  inPolicyOrder,
  problemChecks,
  rejectValues,
  suggestedReason,
  suggestedRuleIds,
} from "@/features/admin/moderation/utils/ai-review";
import { aiReview } from "../ai-review-fixture";

describe("problemChecks", () => {
  it("puts the most serious result first, in policy order within a result", () => {
    const review = aiReview({
      checks: {
        "JP-01": { status: "unchecked" },
        "JP-03": { status: "warning" },
        "JP-06": { status: "insufficient_data" },
        "JP-08": { status: "violation" },
        "JP-10": { status: "violation" },
        "JP-15": { status: "warning" },
      },
    });
    expect(problemChecks(review).map((check) => check.rule_id)).toEqual([
      "JP-08",
      "JP-10",
      "JP-03",
      "JP-15",
      "JP-06",
      "JP-01",
    ]);
  });
});

describe("suggestedRuleIds", () => {
  it("takes the violations worth a rejection and nothing else", () => {
    const review = aiReview({
      checks: {
        "JP-04": { status: "violation" },
        "JP-08": { status: "violation" },
        "JP-09": { status: "warning" },
        "JP-11": { status: "insufficient_data" },
        "JP-12": { status: "unchecked" },
        // Advice never rejects a posting, and a severity this build does not know is not one of the two.
        "JP-15": { status: "violation" },
        "JP-13": { status: "violation", severity: null },
      },
    });
    expect(suggestedRuleIds(review)).toEqual(["JP-04", "JP-08"]);
  });

  it("leaves out a rule the picker cannot show, and suggests nothing without a review", () => {
    const review = aiReview({
      policy_checks: [
        {
          rule_id: "JP-99",
          severity: "block",
          status: "violation",
          evidence: "",
          suggestion: "From a newer policy.",
        },
      ],
    });
    expect(suggestedRuleIds(review)).toEqual([]);
    expect(suggestedRuleIds(null)).toEqual([]);
  });
});

describe("suggestedReason", () => {
  const review = aiReview({
    checks: {
      "JP-08": { status: "violation", suggestion: "Add the\n salary range. " },
      "JP-10": { status: "violation", suggestion: "Remove the phone number." },
      "JP-13": { status: "violation", suggestion: "" },
    },
  });

  it("writes one line per chosen rule and skips a rule without a suggestion", () => {
    expect(suggestedReason(review, ["JP-10", "JP-08", "JP-13"])).toBe(
      "JP-08: Add the salary range.\nJP-10: Remove the phone number.",
    );
    expect(suggestedReason(review, [])).toBe("");
    expect(suggestedReason(null, ["JP-08"])).toBe("");
  });

  it("is cut at 1000 characters, counted like the server does", () => {
    const long = aiReview({
      checks: {
        "JP-08": { status: "violation", suggestion: "😀".repeat(1200) },
      },
    });
    const reason = suggestedReason(long, ["JP-08"]);
    expect(Array.from(reason)).toHaveLength(1000);
    expect(reason.endsWith("😀")).toBe(true);
  });
});

describe("rejectValues", () => {
  const review = aiReview({
    checks: {
      "JP-08": { status: "violation", suggestion: "Add the salary range." },
      "JP-10": { status: "warning", suggestion: "Remove the phone number." },
    },
  });

  it("fills an untouched form from the review", () => {
    expect(
      rejectValues({ rule_ids: null, reject_reason: null }, review),
    ).toEqual({
      rule_ids: ["JP-08"],
      reject_reason: "JP-08: Add the salary range.",
    });
    expect(rejectValues({ rule_ids: null, reject_reason: null }, null)).toEqual(
      { rule_ids: [], reject_reason: "" },
    );
  });

  it("lets the untouched reason follow the chosen rules", () => {
    expect(
      rejectValues({ rule_ids: ["JP-10"], reject_reason: null }, review)
        .reject_reason,
    ).toBe("JP-10: Remove the phone number.");
  });

  it("keeps what the Admin chose and typed, even when it is empty", () => {
    expect(rejectValues({ rule_ids: [], reject_reason: "" }, review)).toEqual({
      rule_ids: [],
      reject_reason: "",
    });
    expect(
      rejectValues({ rule_ids: ["JP-01"], reject_reason: "Mine" }, review),
    ).toEqual({ rule_ids: ["JP-01"], reject_reason: "Mine" });
  });
});

describe("inPolicyOrder", () => {
  it("sorts rules and drops unknown and repeated ones", () => {
    expect(inPolicyOrder(["JP-10", "JP-02", "JP-10", "JP-99"])).toEqual([
      "JP-02",
      "JP-10",
    ]);
  });
});

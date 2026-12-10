import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  PostingProgress,
  type ProgressPosting,
} from "@/features/recruiter/job-postings/components/posting-progress";

const posting = (over: Partial<NonNullable<ProgressPosting>> = {}) => ({
  status: "pending" as const,
  review_submitted: false,
  core_question_count: 8,
  interview_slot: null,
  ...over,
});

function steps(value: ProgressPosting, locale: "en" | "vi" = "en") {
  renderWithIntl(<PostingProgress posting={value} />, { locale });
  const list = screen.getByRole("list", {
    name: locale === "vi" ? "Tiến trình tin tuyển dụng" : "Posting progress",
  });
  return within(list)
    .getAllByRole("listitem")
    .map((item) => ({
      text: item.textContent ?? "",
      title: item.getAttribute("title") ?? "",
      current: item.getAttribute("aria-current") === "step",
    }));
}

describe("PostingProgress", () => {
  it("runs from requirements to screening", () => {
    const labels = [
      "Requirements",
      "Questions",
      "Evaluation",
      "Admin review",
      "Fund slots",
      "Screening",
    ];
    const all = steps(posting());
    expect(all).toHaveLength(labels.length);
    labels.forEach((label, index) =>
      expect(all[index].text).toContain(label),
    );
  });

  it("marks evaluation as the optional step to do before submitting", () => {
    const all = steps(posting());
    const evaluation = all[2];
    expect(evaluation.current).toBe(true);
    expect(evaluation.title).toContain("Optional: defaults apply");
  });

  it("keeps the questions step current while grading is incomplete", () => {
    const all = steps(posting({ grading_ready: false }));
    expect(all[1].current).toBe(true);
    expect(all[1].title).toContain("Review grading configuration");
    expect(all[2].current).toBe(false);
    expect(all[3].title).toContain("Not submitted");
  });

  it("waits on the administrator once submitted", () => {
    const all = steps(posting({ review_submitted: true }));
    expect(all[3]).toMatchObject({ current: true });
    expect(all[3].title).toContain("Waiting for an administrator");
    expect(all[5].title).toContain("After approval and funding");
  });

  it("asks for funding once approved, and screening starts after it", () => {
    const approved = steps(posting({ status: "open" }));
    expect(approved[4]).toMatchObject({ current: true });
    expect(approved[4].title).toContain("Fund slots to publish");
    expect(approved[5].title).toContain("After funding");
    expect(approved[5].current).toBe(false);
  });

  it("screens while the posting takes applications", () => {
    const live = steps(posting({ status: "open", interview_slot: 5 }));
    expect(live[4].title).toContain("Slots funded");
    expect(live[5]).toMatchObject({ current: true });
    expect(live[5].title).toContain("Taking applications");
  });

  it("keeps screening while closed intake finishes its interviews", () => {
    const all = steps(posting({ status: "intake_closed", interview_slot: 5 }));
    expect(all[5]).toMatchObject({ current: true });
    expect(all[5].title).toContain("Intake closed, finishing interviews");
  });

  it("finishes screening when the posting closes, funded or not", () => {
    const funded = steps(posting({ status: "closed", interview_slot: 5 }));
    expect(funded[5].title).toContain("Closed");
    expect(funded[5].current).toBe(false);
    document.body.innerHTML = "";
    const unfunded = steps(posting({ status: "closed", interview_slot: null }));
    expect(unfunded[4].title).toContain("Never funded");
  });

  it("flags the admin step when changes were requested", () => {
    const all = steps(posting({ status: "rejected" }));
    expect(all[3].title).toContain("Changes requested");
    expect(all[5].title).toContain("After approval and funding");
  });

  it("tells the path in Vietnamese, with screen-reader state and tooltip detail", () => {
    const all = steps(
      posting({ status: "open", interview_slot: 5, core_question_count: 1 }),
      "vi",
    );
    expect(all[0].text).toContain("Yêu cầu (đã xong)");
    expect(all[0].title).toBe("Đã xem lại và lưu");
    expect(all[1].text).toContain("Câu hỏi (đã xong)");
    expect(all[1].title).toBe("1 câu hỏi");
    expect(all[4].title).toContain("Đã nạp lượt");
    expect(all[5]).toMatchObject({ current: true });
    expect(all[5].text).toContain("(bước hiện tại)");
    expect(all[5].title).toContain("Đang nhận đơn ứng tuyển");
  });
});

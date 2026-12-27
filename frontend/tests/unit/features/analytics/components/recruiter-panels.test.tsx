import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import { PreFlightReadinessCard } from "@/features/analytics/components/preflight-readiness-card";
import { ReusableBankCalibrationStrip } from "@/features/analytics/components/reusable-bank-calibration-strip";
import { VideoQuestionTimelineCard } from "@/features/analytics/components/video-question-timeline-card";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));

const show = (ui: ReactElement, data: unknown, locale: "vi" | "en" = "vi") => {
  mocks.get.mockResolvedValue({ data: { success: true, data } });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
    { locale },
  );
};
// What the server writes; none of it may reach a Vietnamese page when the code is known.
const server = { title: "Server title", detail: "Server detail" };

const preflight = {
  job_posting_id: "p1",
  readiness_score: 55,
  ready_to_submit: false,
  submission_count: 0,
  seniority_level: "intern",
  required_skill_count: 9,
  recommended_max_required: 6,
  checks: [
    {
      code: "jd_requirement_inflation",
      status: "warn",
      params: { count: 9, max: 6, level: "intern" },
      ...server,
    },
    {
      code: "tight_time_budget",
      status: "warn",
      params: { minutes: 1.6667 },
      ...server,
    },
    { code: "missing_salary_range", status: "fail", ...server },
  ],
};

beforeEach(() => vi.clearAllMocks());

describe("the recruiter's insight panels", () => {
  it("writes the checks before a submission in Vietnamese", async () => {
    show(<PreFlightReadinessCard jobPostingId="p1" />, preflight);
    expect(
      await screen.findByRole("heading", {
        name: "Kiểm tra trước khi gửi duyệt",
      }),
    ).toBeInTheDocument();
    for (const text of [
      "Có 9 kỹ năng bắt buộc (nên từ 6 trở xuống với cấp bậc Thực tập sinh)",
      "Thời gian gấp: 1,7 phút cho mỗi câu hỏi",
      "Chưa có đủ mức lương",
    ])
      expect(screen.getByText(text)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Server");
  });

  it("shows a check as the server wrote it when it is unknown or lacks its values", async () => {
    show(<PreFlightReadinessCard jobPostingId="p1" />, {
      ...preflight,
      checks: [
        {
          code: "added_later",
          status: "warn",
          title: "A new check",
          detail: "",
        },
        {
          code: "incomplete_grading",
          status: "fail",
          title: "2 questions",
          detail: "",
        },
      ],
    });
    expect(await screen.findByText("A new check")).toBeInTheDocument();
    expect(screen.getByText("2 questions")).toBeInTheDocument();
  });

  it("explains the question calibration", async () => {
    show(
      <ReusableBankCalibrationStrip />,
      {
        summary: {
          total_active: 4,
          with_data_count: 1,
          needs_attention_count: 1,
        },
        items: [
          {
            reusable_question_id: "q1",
            status: "ready",
            difficulty: "easy",
            sample_count: 7,
            calibration_tags: ["too_easy", "added_later"],
            avg_score: 91.6,
            score_stddev: 4.24,
            skip_rate: 0,
            repeat_rate: 0.1,
            avg_follow_ups: 0.5,
          },
        ],
      },
      "vi",
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Xem chi tiết" }),
    );
    for (const text of [
      "1/4 câu hỏi có đủ dữ liệu",
      "Quá dễ",
      "added later",
      "TB: 92",
      "Độ lệch chuẩn: 4,2",
      "Câu hỏi thêm: 0,5",
    ])
      expect(document.body).toHaveTextContent(text);
  });

  it("names what the AI saw in the video", async () => {
    const seek = vi.fn();
    const event = (type: string, start_ms: number | null) => ({
      type,
      start_ms,
      end_ms: null,
      evidence: "",
    });
    show(
      <VideoQuestionTimelineCard
        postingId="p1"
        applicationId="a1"
        onSeek={seek}
      />,
      {
        clock_exact: false,
        chapters: [
          {
            question_number: 2,
            question_text: "Explain an index.",
            difficulty: "medium",
            score: 70,
            start_ms: 61_000,
            events: [event("LOOKING_AWAY", 65_000)],
          },
        ],
        unaligned_events: [event("PHONE_USAGE", null)],
      },
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "1:05 · Nhìn đi chỗ khác" }),
    );
    expect(seek).toHaveBeenCalledWith(65_000);
    for (const text of [
      "Câu 2",
      "Trung bình",
      "1 quan sát",
      "Quan sát khác (1)",
      "Điện thoại",
    ])
      expect(screen.getByText(text)).toBeInTheDocument();
  });
});

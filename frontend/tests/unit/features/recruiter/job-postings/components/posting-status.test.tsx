import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { PostingStatus } from "@/features/recruiter/job-postings/components/posting-status";

describe("PostingStatus", () => {
  it("distinguishes an approved posting waiting for funding from a live vacancy", () => {
    const props = {
      status: "open" as const,
      questionBankReady: true,
      reviewSubmitted: true,
      interviewSlot: null,
    };
    renderWithIntl(<PostingStatus {...props} />);

    expect(screen.getByText("Needs funding")).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
  });

  it("marks an approved and funded posting as live", () => {
    const props = {
      status: "open" as const,
      questionBankReady: true,
      reviewSubmitted: true,
      interviewSlot: 2,
    };
    renderWithIntl(<PostingStatus {...props} />);

    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.queryByText("Needs funding")).not.toBeInTheDocument();
  });

  it("keeps closed intake distinct from a live posting even when slots are funded", () => {
    const props = {
      status: "intake_closed" as const,
      questionBankReady: true,
      reviewSubmitted: true,
      interviewSlot: 2,
    };
    renderWithIntl(<PostingStatus {...props} />);

    expect(screen.getByText("Applications closed")).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
  });
});

it("does not claim a posting is live before its funding state has loaded", () => {
  renderWithIntl(
    <PostingStatus status="open" questionBankReady reviewSubmitted />,
  );
  expect(screen.getByText("Approved")).toBeInTheDocument();
  expect(screen.queryByText("Live")).not.toBeInTheDocument();
});

describe("PostingStatus in Vietnamese", () => {
  const props = { questionBankReady: true, reviewSubmitted: true };

  it("labels each stage in Vietnamese", () => {
    const cases = [
      [{ status: "open" as const, interviewSlot: null }, "Chờ nạp lượt"],
      [{ status: "open" as const, interviewSlot: 2 }, "Đang tuyển"],
      [{ status: "pending" as const }, "Chờ duyệt"],
      [
        { status: "intake_closed" as const, interviewSlot: 2 },
        "Ngừng nhận hồ sơ",
      ],
      [{ status: "closed" as const }, "Đã đóng"],
      [{ status: "rejected" as const }, "Cần chỉnh sửa"],
    ] as const;
    for (const [extra, label] of cases) {
      const { unmount } = renderWithIntl(
        <PostingStatus {...props} {...extra} />,
        { locale: "vi" },
      );
      expect(screen.getByText(label)).toBeInTheDocument();
      unmount();
    }
  });

  it("calls a posting that was not submitted a draft, with or without questions", () => {
    const { rerender } = renderWithIntl(
      <PostingStatus
        status="pending"
        questionBankReady={false}
        reviewSubmitted={false}
      />,
      { locale: "vi" },
    );
    expect(screen.getByText("Bản nháp")).toBeInTheDocument();
    rerender(
      <PostingStatus
        status="pending"
        questionBankReady
        reviewSubmitted={false}
      />,
    );
    expect(screen.getByText("Bản nháp")).toBeInTheDocument();
  });

  it("distinguishes a withdrawn posting from a fresh draft in English and Vietnamese", () => {
    const { unmount } = renderWithIntl(
      <PostingStatus
        status="pending"
        reviewSubmitted={false}
        reviewWithdrawnAt="2026-10-13T08:00:00Z"
      />,
      { locale: "en" },
    );
    expect(screen.getByText("Withdrawn")).toBeInTheDocument();
    expect(screen.queryByText("Draft")).not.toBeInTheDocument();
    unmount();

    renderWithIntl(
      <PostingStatus
        status="pending"
        reviewSubmitted={false}
        reviewWithdrawnAt="2026-10-13T08:00:00Z"
      />,
      { locale: "vi" },
    );
    expect(screen.getByText("Đã rút duyệt")).toBeInTheDocument();
    expect(screen.queryByText("Bản nháp")).not.toBeInTheDocument();
  });
});

import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { RoleReviewSummary } from "@/features/role-profile/components/role-review-summary";
import { RoleProfileSteps } from "@/features/role-profile/components/role-profile-steps";
import type { RoleProfile } from "@/features/role-profile/schemas/role-profile-schema";

const profile: RoleProfile = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Backend Engineer",
  rawText: "JD",
  hasOriginalDocument: false,
  seniorityLevel: "mid",
  requirements: [
    {
      name: "PostgreSQL",
      target: "Proficient",
      kind: "skill",
      category: "database",
      type: "preferred",
      evidenceText: "Experience with PostgreSQL.",
    },
    {
      name: "Kafka",
      target: "Tune consumers",
      kind: "technology",
      category: null,
      type: null,
      evidenceText: null,
    },
  ],
  refinementNote: "Skip front-end <topics>",
  status: "confirmed",
  createdAt: "2026-10-10T00:00:00Z",
};

describe("RoleReviewSummary in Vietnamese", () => {
  it("maps enums to labels and leaves stored and AI text untouched", () => {
    renderWithIntl(<RoleReviewSummary profile={profile} />, { locale: "vi" });
    expect(screen.getByText("Backend Engineer")).toBeInTheDocument();
    expect(screen.getByText("Mid-level")).toBeInTheDocument();
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(
      screen.getByLabelText("Mức thành thạo cho PostgreSQL"),
    ).toHaveTextContent("Thành thạo");
    expect(screen.getByText("Cơ sở dữ liệu · Ưu tiên")).toBeInTheDocument();
    // A target saved in the earlier free-text format shows as written.
    expect(screen.getByText("Tune consumers")).toBeInTheDocument();
    expect(screen.getByLabelText("Mức thành thạo cho Kafka")).toHaveTextContent(
      "Mục tiêu đã lưu",
    );
    expect(screen.getByText("Skip front-end <topics>")).toBeInTheDocument();
    expect(screen.getByText("Ghi chú tinh chỉnh của bạn")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        name: "Bản xem lại vị trí của bạn đã được lưu.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Tiếp tục chọn người phỏng vấn/ }),
    ).toHaveAttribute(
      "href",
      `/interviews/new/interviewer?roleProfileId=${profile.id}`,
    );
    expect(screen.getByRole("link", { name: "Để sau" })).toHaveAttribute(
      "href",
      "/role-profiles",
    );
    expect(
      screen.getByRole("button", { name: "Từ JD — yêu cầu 1" }),
    ).toBeInTheDocument();
  });

  it("includes visible trigger text in the source accordion accessible name (WCAG 2.5.3)", () => {
    renderWithIntl(<RoleReviewSummary profile={profile} />, { locale: "en" });
    const trigger = screen.getByRole("button", {
      name: "From the JD — requirement 1",
    });
    expect(trigger).toHaveTextContent("From the JD");
    expect(trigger.getAttribute("aria-label")).toContain(
      trigger.textContent?.trim() ?? "",
    );
  });
});

describe("RoleReviewSummary exits", () => {
  it("continues to the interviewer step or leaves the profile for later", () => {
    renderWithIntl(<RoleReviewSummary profile={profile} />);
    expect(
      screen.getByRole("link", { name: /Continue to interviewer/ }),
    ).toHaveAttribute(
      "href",
      `/interviews/new/interviewer?roleProfileId=${profile.id}`,
    );
    expect(
      screen.getByRole("link", { name: "Practice later" }),
    ).toHaveAttribute("href", "/role-profiles");
    expect(screen.queryByRole("link", { name: /setup/i })).toBeNull();
  });
});

describe("RoleProfileSteps", () => {
  it("announces progress in the active language", () => {
    const open = vi.fn();
    renderWithIntl(<RoleProfileSteps current="review" onOpenSource={open} />, {
      locale: "vi",
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Thêm mô tả công việc/ }),
    );
    expect(open).toHaveBeenCalledOnce();
    const list = screen.getByRole("list", { name: "Tiến trình hồ sơ vị trí" });
    expect(list).toHaveTextContent("Thêm mô tả công việc (đã xong)");
    expect(list).toHaveTextContent("Xem lại yêu cầu (bước hiện tại)");
    expect(list).toHaveTextContent("Sẵn sàng luyện tập");
  });
});

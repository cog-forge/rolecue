import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { RoleProfileStatus } from "@/features/role-profile/components/role-profile-status";

describe("RoleProfileStatus", () => {
  it.each([
    ["draft", "Bản nháp", "Draft"],
    ["analyzing", "Đang phân tích", "Analyzing"],
    ["review", "Cần xem lại", "Needs review"],
    ["confirmed", "Đã xác nhận", "Confirmed"],
  ] as const)("maps %s to a label per language", (status, vi, en) => {
    const { unmount } = renderWithIntl(<RoleProfileStatus status={status} />, {
      locale: "vi",
    });
    expect(screen.getByText(vi)).toBeInTheDocument();
    unmount();
    renderWithIntl(<RoleProfileStatus status={status} />);
    expect(screen.getByText(en)).toBeInTheDocument();
  });

  it.each(["draft", "analyzing", "review", "confirmed"] as const)(
    "uses design tokens instead of raw Tailwind palette classes for %s",
    (status) => {
      const { container } = renderWithIntl(
        <RoleProfileStatus status={status} />,
      );
      const badge = container.querySelector("[data-slot='badge']");
      expect(badge).not.toBeNull();
      expect(badge?.className).not.toMatch(
        /\b(?:bg|text|border)-(?:blue|amber|gray|slate|red|green|emerald)-[0-9]/,
      );
      expect(badge?.querySelector("[aria-hidden='true']")).not.toBeNull();
    },
  );
});

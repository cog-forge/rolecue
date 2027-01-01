import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { RoleReviewForm } from "@/features/role-profile/components/role-review-form";
import type { RoleProfile } from "@/features/role-profile/schemas/role-profile-schema";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const api = vi.hoisted(() => ({
  getOriginalDocument: vi.fn(),
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "candidate-1" }),
}));
vi.mock("@/features/role-profile/api/requests", async (load) => ({
  ...(await load<object>()),
  getOriginalDocument: api.getOriginalDocument,
}));

const profile = (over: Partial<RoleProfile> = {}): RoleProfile => ({
  id: "22222222-2222-4222-8222-222222222222",
  title: "Backend Engineer",
  rawText: "JD",
  hasOriginalDocument: false,
  seniorityLevel: "senior",
  requirements: [
    {
      name: "Go concurrency",
      target: "Build concurrent services",
      kind: "skill",
      category: "programming_language",
      type: "required",
      evidenceText: "We use Go every day.",
    },
  ],
  refinementNote: "Focus on caching",
  status: "review",
  createdAt: "2026-10-10T00:00:00Z",
  ...over,
});

function renderForm(p: RoleProfile, locale: "en" | "vi" = "vi") {
  const onSave = vi.fn().mockResolvedValue(p);
  const onConfirm = vi.fn().mockResolvedValue(p);
  renderWithIntl(
    <QueryClientProvider client={new QueryClient()}>
      <RoleReviewForm
        profile={p}
        busy={false}
        onSave={onSave}
        onConfirm={onConfirm}
      />
    </QueryClientProvider>,
    { locale },
  );
  return { onSave, onConfirm };
}

describe("RoleReviewForm in Vietnamese", () => {
  it("translates labels and the requirement classification, not AI content", () => {
    renderForm(profile());
    expect(screen.getByLabelText("Tên vị trí")).toHaveValue("Backend Engineer");
    expect(screen.getByLabelText("Cấp bậc")).toHaveTextContent("Senior");
    expect(
      screen.getByRole("heading", { name: /Yêu cầu kỹ thuật/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Yêu cầu 01")).toHaveValue("Go concurrency");
    // The stored legacy target is shown as written; the classification is a chrome label.
    expect(
      screen.getByLabelText("Mức thành thạo cho yêu cầu 1"),
    ).toHaveTextContent("Build concurrent services");
    expect(screen.getByText("Ngôn ngữ · Bắt buộc")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Chi tiết của yêu cầu 1" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa yêu cầu 1" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Bạn muốn tập trung vào gì?")).toBeNull();
    expect(screen.getByText("Đã lưu mọi thay đổi")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lưu lại" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tạo lộ trình" }),
    ).toBeInTheDocument();
  });

  it("shows the evidence quote unchanged under the details", () => {
    renderForm(profile());
    fireEvent.click(
      screen.getByRole("button", { name: "Chi tiết của yêu cầu 1" }),
    );
    expect(screen.getByText(/We use Go every day\./)).toBeInTheDocument();
    expect(screen.getByText("Từ JD")).toBeInTheDocument();
    expect(screen.getByText("Danh mục kỹ năng")).toBeInTheDocument();
    expect(screen.getByText("Mức ưu tiên")).toBeInTheDocument();
  });

  it("validates in Vietnamese through the schema factory", async () => {
    const { onSave } = renderForm(profile());
    fireEvent.change(screen.getByLabelText("Tên vị trí"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu lại" }));
    expect(
      await screen.findByText("Hãy nhập từ 1 đến 200 ký tự."),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("asks for a seniority before confirming, in Vietnamese", async () => {
    const { onConfirm } = renderForm(profile({ seniorityLevel: null }));
    fireEvent.click(screen.getByRole("button", { name: "Tạo lộ trình" }));
    expect(
      await screen.findByText("Hãy chọn cấp bậc trước."),
    ).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("requires a skill category in the active language", async () => {
    renderForm(profile({ requirements: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu lại" }));
    await waitFor(() =>
      expect(
        screen.getByText("Hãy giữ lại ít nhất một yêu cầu kỹ thuật."),
      ).toBeInTheDocument(),
    );
  });

  it("keeps the English wording in English", () => {
    renderForm(profile(), "en");
    expect(screen.getByLabelText("Role title")).toBeInTheDocument();
    expect(screen.getByText("Language · Required")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Build my roadmap" }),
    ).toBeInTheDocument();
  });
});

describe("the collapsible job description below the requirements", () => {
  it("is collapsed by default, marks what was found when opened, and points at the requirement being looked at", () => {
    renderForm(profile({ rawText: "About us.\nWe use Go every day.\nBye." }));
    const toggle = screen.getByRole("button", { name: "Tài liệu đã tải lên" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("We use Go every day.")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const quote = screen.getByText("We use Go every day.");
    expect(quote.tagName).toBe("MARK");
    expect(quote).not.toHaveAttribute("data-active");
    fireEvent.focus(screen.getByLabelText("Yêu cầu 01"));
    expect(quote).toHaveAttribute("data-active", "true");
  });

  it("auto-opens and switches to text when clicking show in text from a requirement", () => {
    Element.prototype.scrollIntoView = vi.fn();
    renderForm(
      profile({
        rawText: "We use Go every day.",
        hasOriginalDocument: true,
      }),
      "en",
    );
    const toggle = screen.getByRole("button", { name: "Uploaded document" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      screen.getByRole("button", { name: "Details for requirement 1" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Show in text" }));
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const quote = screen.getByText("We use Go every day.");
    expect(quote.tagName).toBe("MARK");
    expect(quote).toHaveAttribute("data-active", "true");
  });

  it("goes from the marked text to its requirement", () => {
    Element.prototype.scrollIntoView = vi.fn();
    renderForm(profile({ rawText: "We use Go every day." }));
    fireEvent.click(
      screen.getByRole("button", { name: "Tài liệu đã tải lên" }),
    );
    fireEvent.click(screen.getByText("We use Go every day."));
    expect(screen.getByLabelText("Yêu cầu 01")).toHaveFocus();
  });

  it("offers PDF and open-in-new-tab only when an original document exists", async () => {
    renderForm(profile(), "en");
    expect(
      screen.queryByRole("button", { name: /Open in new tab/i }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Uploaded document" }));
    expect(screen.queryByRole("tab", { name: "PDF" })).toBeNull();
  });

  it("opens to the PDF viewer with #navpanes=0 when an original document exists", async () => {
    api.getOriginalDocument.mockResolvedValueOnce(
      "https://example.com/jd.pdf?token=abc",
    );
    renderForm(profile({ hasOriginalDocument: true }), "en");
    expect(
      screen.getByRole("button", { name: "Open in new tab" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Uploaded document" }));
    const frame = await screen.findByTitle("Original PDF of Backend Engineer");
    expect(frame).toHaveAttribute(
      "src",
      "https://example.com/jd.pdf?token=abc#navpanes=0",
    );
    expect(screen.getByRole("tab", { name: "Text" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "PDF" })).toBeInTheDocument();
  });
});

it("preserves an existing refinement note when submitting without showing the note field", async () => {
  const { onConfirm } = renderForm(
    profile({ refinementNote: "Focus on: Go concurrency" }),
    "en",
  );
  expect(screen.queryByLabelText("What should we focus on?")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Build my roadmap" }));
  await waitFor(() =>
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ refinementNote: "Focus on: Go concurrency" }),
    ),
  );
});

it.each(["en", "vi"] as const)(
  "locks the review controls until confirmation settles (%s)",
  async (locale) => {
    let finish: ((value: RoleProfile) => void) | undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<RoleProfile>((resolve) => {
          finish = resolve;
        }),
    );
    const onSave = vi.fn().mockResolvedValue(profile());
    renderWithIntl(
      <QueryClientProvider client={new QueryClient()}>
        <RoleReviewForm
          profile={profile()}
          busy={false}
          onSave={onSave}
          onConfirm={onConfirm}
        />
      </QueryClientProvider>,
      { locale },
    );
    const confirm = screen.getByRole("button", {
      name: locale === "en" ? "Build my roadmap" : "Tạo lộ trình",
    });
    const save = screen.getByRole("button", {
      name: locale === "en" ? "Save for later" : "Lưu lại",
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(confirm).toBeDisabled();
    expect(save).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
    finish?.(profile());
    await waitFor(() => expect(confirm).toBeEnabled());
  },
);

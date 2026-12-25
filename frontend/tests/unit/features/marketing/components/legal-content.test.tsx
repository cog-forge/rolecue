import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import {
  LegalContent,
  type LegalKind,
} from "@/features/marketing/components/legal-content";
import type { AppLocale } from "@/lib/i18n/config";
import { messagesFor, renderWithIntl } from "@tests/helpers/intl";

vi.mock("@/lib/pricing/use-public-prices", () => ({
  usePriceCopyValues: () => ({ practice: 5, interviewSlot: 1, avatarSlot: 1 }),
}));

const pages = (["terms", "privacy"] as const).flatMap((kind) =>
  (["en", "vi"] as const).map((locale) => [kind, locale] as const),
);

const mount = (kind: LegalKind, locale: AppLocale, supportEmail?: string) =>
  renderWithIntl(<LegalContent kind={kind} supportEmail={supportEmail} />, {
    locale,
  });

describe("Terms and Privacy Policy", () => {
  it.each(pages)("prints every statement of %s in %s", (kind, locale) => {
    const { container } = mount(kind, locale);
    const { aiTasks, ...sections } = messagesFor(locale).public[
      kind
    ] as unknown as Record<string, Record<string, string>>;
    for (const [id, { title, ...statements }] of Object.entries(sections)) {
      const section = screen.getByRole("region", { name: title });
      expect(section.querySelector("h2")).toHaveAttribute("id", id);
      expect(
        within(section).getAllByRole("listitem").length,
      ).toBeGreaterThanOrEqual(Object.keys(statements).length);
    }
    if (aiTasks)
      expect(
        screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
      ).toHaveLength(Object.keys(aiTasks).length - 2);
    // A key without a text would print as its own name.
    expect(container.textContent).not.toMatch(/public\.[a-z]/);
    expect(container.textContent).not.toMatch(/draft for|bản dự thảo/i);
  });

  it.each(pages)(
    "links every section at the top of %s in %s",
    (kind, locale) => {
      mount(kind, locale);
      const nav = screen.getByRole("navigation", {
        name: messagesFor(locale).public.policy.onThisPage,
      });
      for (const link of within(nav).getAllByRole("link")) {
        const target = document.querySelector(link.getAttribute("href") ?? "");
        expect(target).toHaveTextContent(link.textContent ?? "");
      }
    },
  );

  it("shows the version and the date it took effect", () => {
    mount("terms", "vi");
    expect(screen.getByText("1.0")).toBeInTheDocument();
    expect(document.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-12-25",
    );
  });

  it("points recruiters to the posting policy and says the interviewer is AI", () => {
    mount("terms", "vi");
    expect(
      screen.getByRole("link", { name: "Chính sách đăng tin tuyển dụng" }),
    ).toHaveAttribute("href", "/posting-policy");
    expect(
      screen.getByText("Người phỏng vấn là AI, không phải người thật."),
    ).toBeInTheDocument();
  });

  it("gives the contact address once there is one", () => {
    const { unmount } = mount("privacy", "en");
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    unmount();
    mount("privacy", "en", "help@example.com");
    expect(
      screen.getByRole("link", { name: "help@example.com" }),
    ).toHaveAttribute("href", "mailto:help@example.com");
  });
});

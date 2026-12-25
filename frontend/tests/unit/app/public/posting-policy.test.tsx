import { cleanup, screen, within } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messagesFor, renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import {
  policyRuleAnchor,
  postingPolicy,
} from "@/lib/posting-policy/posting-policy";
import { generateMetadata } from "@/app/(public)/posting-policy/page";
import { PostingPolicyContent } from "@/features/marketing/components/posting-policy-page";
import { PublicPageShell } from "@/features/marketing/components/public-page-shell";

const mocks = vi.hoisted(() => ({ locale: "en" as AppLocale }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: mocks.locale,
      messages: messagesFor(mocks.locale),
      namespace: namespace as "public.pages",
    }),
}));

async function mount(locale: AppLocale) {
  mocks.locale = locale;
  // The page is this composition; the shell is an async server component, so it is awaited here.
  return renderWithIntl(
    await PublicPageShell({
      activeKind: "postingPolicy",
      children: <PostingPolicyContent />,
    }),
    { locale },
  );
}

afterEach(() => window.history.replaceState(null, "", "/"));

describe("Job Posting Policy page", () => {
  it.each(["en", "vi"] as const)(
    "shows all 15 rules in %s, each under its anchor with its severity",
    async (locale) => {
      const { container } = await mount(locale);
      const severity = messagesFor(locale).common.postingPolicy.severity;

      expect(postingPolicy.rules).toHaveLength(15);
      expect(screen.getAllByRole("article")).toHaveLength(15);
      for (const rule of postingPolicy.rules) {
        const article = container.querySelector<HTMLElement>(
          `#${policyRuleAnchor(rule.id)}`,
        );
        expect(article).not.toBeNull();
        const text = within(article!);
        expect(
          text.getByRole("heading", { name: rule.title[locale] }),
        ).toBeInTheDocument();
        expect(text.getByText(rule.id)).toBeInTheDocument();
        expect(text.getByText(rule.body[locale])).toBeInTheDocument();
        expect(text.getByText(severity[rule.severity])).toBeInTheDocument();
        if (rule.exception)
          expect(article).toHaveTextContent(rule.exception[locale]);
      }
    },
  );

  it("says what each severity leads to, the version and how a posting is reviewed", async () => {
    await mount("en");
    expect(
      screen.getByRole("heading", { level: 1, name: "Job Posting Policy" }),
    ).toBeInTheDocument();
    expect(screen.getByText(postingPolicy.version)).toBeInTheDocument();
    expect(screen.getByText("Dec 25, 2026")).toHaveAttribute(
      "datetime",
      "2026-12-25",
    );
    expect(
      within(screen.getByRole("region", { name: "Block" })).getByText(
        /can lead to a locked account/,
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Must fix" })).getByText(
        /Fix it and resubmit/,
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Advice" })).getByText(
        /can still be approved/,
      ),
    ).toBeInTheDocument();
    const review = screen.getByRole("region", {
      name: "How a posting is reviewed",
    });
    expect(within(review).getAllByRole("listitem")).toHaveLength(4);
    // No turnaround time is promised.
    expect(review).not.toHaveTextContent(/working day|within \d/);
  });

  it("links every section of the page to a real anchor", async () => {
    const { container } = await mount("vi");
    const links = within(
      screen.getByRole("navigation", { name: "Trong trang này" }),
    ).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Chặn (7)",
      "Phải sửa (7)",
      "Nhắc (1)",
      "Tin được duyệt thế nào",
    ]);
    for (const link of links)
      expect(
        container.querySelector(link.getAttribute("href")!),
      ).toBeInTheDocument();
  });

  it("is not marked as a draft and is the current page in the footer only", async () => {
    await mount("vi");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole("navigation", { name: "Điều hướng chân trang" }),
      ).getByRole("link", { name: "Chính sách đăng tin" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(
        screen.getByRole("navigation", { name: "Điều hướng trang công khai" }),
      ).queryByRole("link", { name: "Chính sách đăng tin" }),
    ).not.toBeInTheDocument();
  });

  it("has a translated title and description", async () => {
    mocks.locale = "vi";
    expect(await generateMetadata()).toEqual({
      title: "Chính sách đăng tin tuyển dụng",
      description:
        "Các quy tắc đăng tin tuyển dụng trên RoleCue và cách một tin được duyệt.",
    });
  });

  it("lands on the rule in the address again once the page is on screen", async () => {
    // The router's state on the history entry must survive, or going back stops working.
    const state = { __NA: true };
    window.history.replaceState(state, "", "/posting-policy#jp-10");
    const entries = window.history.length;
    const { container } = await mount("en");
    expect(window.location.hash).toBe("#jp-10");
    expect(container.querySelector(":target")).toHaveAttribute("id", "jp-10");
    expect(window.history.state).toEqual(state);
    expect(window.history.length).toBe(entries);
    cleanup();
  });
});

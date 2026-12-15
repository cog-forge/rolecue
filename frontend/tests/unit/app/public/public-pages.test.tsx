import { isValidElement } from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messagesFor, renderWithIntl } from "@tests/helpers/intl";
import PublicError from "@/app/(public)/error";
import PublicLoading from "@/app/(public)/loading";
import type { AppLocale } from "@/lib/i18n/config";

const mocks = vi.hoisted(() => ({
  locale: "en" as AppLocale,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: mocks.locale,
      messages: messagesFor(mocks.locale),
      namespace: namespace as "public.pages",
    }),
}));

vi.mock("@/lib/pricing/use-public-prices", () => ({
  usePriceCopyValues: () => ({ practice: 5, interviewSlot: 1, avatarSlot: 1 }),
}));

async function resolveAsyncServerTree(
  node: React.ReactNode,
): Promise<React.ReactElement> {
  if (
    isValidElement(node) &&
    typeof node.type === "function" &&
    node.type.constructor.name === "AsyncFunction"
  ) {
    const fn = node.type as (props: unknown) => Promise<React.ReactElement>;
    return resolveAsyncServerTree(await fn(node.props));
  }
  return node as React.ReactElement;
}

function renderWithQuery(ui: React.ReactElement, locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
    { locale },
  );
}

describe("public information pages and route states", () => {
  it("distinguishes header and footer nav landmarks and marks the active page", async () => {
    mocks.locale = "en";
    const { PublicPageShell } =
      await import("@/features/marketing/components/public-page-shell");

    renderWithIntl(
      await PublicPageShell({
        activeKind: "privacy",
        children: <h1>Privacy</h1>,
      }),
      { locale: "en" },
    );

    const headerNav = screen.getByRole("navigation", {
      name: "Public navigation",
    });
    const footerNav = screen.getByRole("navigation", {
      name: "Footer navigation",
    });

    expect(
      within(headerNav).getByRole("link", { name: "Privacy" }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      within(headerNav).getByRole("link", { name: "Pricing" }),
    ).not.toHaveAttribute("aria-current");
    expect(
      within(footerNav).getByRole("link", { name: "Privacy" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("renders InformationPage for pricing with primary sign-in CTA and no draft notice", async () => {
    mocks.locale = "en";
    const { InformationPage } =
      await import("@/features/marketing/components/information-page");

    renderWithQuery(
      await resolveAsyncServerTree(await InformationPage({ kind: "pricing" })),
      "en",
    );

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Coins for the work you do.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Sign in to your account" }),
    ).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("renders InformationPage for terms in Vietnamese with draft notice and active nav state", async () => {
    mocks.locale = "vi";
    const { InformationPage } =
      await import("@/features/marketing/components/information-page");

    renderWithQuery(
      await resolveAsyncServerTree(await InformationPage({ kind: "terms" })),
      "vi",
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Sử dụng RoleCue." }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      /bản thông tin dự thảo/i,
    );
    const headerNav = screen.getByRole("navigation", {
      name: "Điều hướng trang công khai",
    });
    expect(
      within(headerNav).getByRole("link", { name: "Điều khoản" }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("renders PublicError inside a main landmark with an h1 and working retry button", () => {
    const reset = vi.fn();
    renderWithIntl(
      <PublicError error={new Error("internal stack")} reset={reset} />,
      { locale: "en" },
    );

    const main = screen.getByRole("main");
    expect(within(main).getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText("internal stack")).not.toBeInTheDocument();

    fireEvent.click(within(main).getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(within(main).getByRole("link", { name: /home/i })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("renders PublicLoading inside a main landmark with a polite status region", () => {
    renderWithIntl(<PublicLoading />, { locale: "vi" });

    const main = screen.getByRole("main");
    expect(within(main).getByRole("status")).toHaveTextContent(
      "Đang tải trang",
    );
  });
});

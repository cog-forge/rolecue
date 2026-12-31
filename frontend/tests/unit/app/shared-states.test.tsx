import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import NotFound from "@/app/not-found";
import WorkspaceNotFound from "@/app/(workspace)/not-found";
import WorkspaceError from "@/app/(workspace)/error";
import Loading from "@/app/(workspace)/loading";
import { workspacePathRegexSource } from "@/config/routes";
import { isWorkspacePath } from "@/config/navigation";
import { renderWithIntl } from "../../helpers/intl";

const sessionMocks = vi.hoisted(() => ({
  role: "recruiter" as "candidate" | "recruiter" | "admin",
}));
const auth = vi.hoisted(() => ({
  session: null as { user: { role: string } } | null,
}));
vi.mock("@/lib/auth/client", () => ({
  authClient: { useSession: () => ({ data: auth.session }) },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "u-1", role: sessionMocks.role }),
}));

describe("shared page states", () => {
  it("renders the not-found page in Vietnamese", () => {
    renderWithIntl(<NotFound />, { locale: "vi" });
    expect(
      screen.getByRole("heading", { name: "Không tìm thấy trang" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Về trang chủ" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("sends someone signed in back to their workspace instead of to Sign in", () => {
    auth.session = { user: { role: "recruiter" } };
    const view = renderWithIntl(<NotFound />);
    expect(
      screen.getByRole("link", { name: "Return to workspace" }),
    ).toHaveAttribute("href", "/recruiter/dashboard");
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    view.unmount();

    auth.session = null;
    renderWithIntl(<NotFound />);
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
  });

  it("filters the real 404 destinations without navigating", () => {
    renderWithIntl(<NotFound />, { locale: "en" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search pages" }), {
      target: { value: "pricing" },
    });
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute(
      "href",
      "/pricing",
    );
    expect(
      screen.queryByRole("link", { name: "Return home" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search pages" }), {
      target: { value: "nothing matches" },
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "No pages match your search.",
    );
  });

  it("renders workspace errors in Vietnamese", () => {
    renderWithIntl(
      <WorkspaceError
        error={new Error("private technical detail")}
        reset={vi.fn()}
      />,
      {
        locale: "vi",
      },
    );
    expect(
      screen.getByRole("heading", { name: "Không thể tải trang này" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
    expect(
      screen.queryByText("private technical detail"),
    ).not.toBeInTheDocument();
  });

  it("announces loading in Vietnamese", () => {
    renderWithIntl(<Loading />, { locale: "vi" });
    expect(screen.getByRole("status")).toHaveTextContent("Đang tải trang");
  });

  it("renders role-aware workspace 404 destinations instead of public login/job links", () => {
    sessionMocks.role = "recruiter";
    renderWithIntl(<WorkspaceNotFound />, { locale: "en" });
    expect(
      screen.getByRole("link", { name: "Return to workspace" }),
    ).toHaveAttribute("href", "/recruiter/dashboard");
    expect(screen.getByRole("link", { name: "Postings" })).toHaveAttribute(
      "href",
      "/recruiter/job-postings",
    );
    expect(
      screen.queryByRole("link", { name: "Sign in" }),
    ).not.toBeInTheDocument();
  });

  it("keeps inline theme script workspace regex aligned with isWorkspacePath", () => {
    const regex = new RegExp(workspacePathRegexSource());
    for (const path of [
      "/marketplace",
      "/marketplace/my-listings",
      "/roadmaps",
      "/dashboard",
      "/recruiter/job-postings",
    ]) {
      expect(regex.test(path)).toBe(true);
      expect(isWorkspacePath(path)).toBe(true);
    }
    for (const path of ["/", "/login", "/pricing", "/privacy"]) {
      expect(regex.test(path)).toBe(false);
      expect(isWorkspacePath(path)).toBe(false);
    }
  });
});

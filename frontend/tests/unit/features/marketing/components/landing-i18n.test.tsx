import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { expect, it, vi } from "vitest";
import { RoleCueLanding } from "@/features/marketing/components/rolecue-landing";

vi.mock("@/lib/pricing/use-public-prices", () => ({
  usePublicPrices: () => ({ practice_coins: 5 }),
  usePriceCopyValues: () => ({ practice: 5, interviewSlot: 1, avatarSlot: 1 }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// The header asks Better Auth for the session. A real session store schedules its cleanup a second after the
// last render, which can fire after this file's jsdom is gone ("window is not defined"), so a visitor is fixed.
vi.mock("@/lib/auth/client", () => ({
  authClient: { useSession: () => ({ data: null, isPending: false }) },
}));

const headings = {
  en: [
    "How a practice session works",
    "Then the door opens",
    "Change the room, change the mood",
    "Three candidates, one question",
    "One ticket, four sessions",
    "Ask Cue before you start",
    "The room is open",
  ],
  vi: [
    "Một buổi luyện diễn ra thế nào",
    "Rồi cánh cửa mở",
    "Đổi phòng, đổi cả không khí",
    "Ba ứng viên, cùng một câu hỏi",
    "Một vé, bốn buổi luyện",
    "Hỏi Cue trước khi bắt đầu",
    "Phòng đang mở",
  ],
} as const;

it.each(["en", "vi"] as const)("tells the same story in %s", (locale) => {
  renderWithIntl(<RoleCueLanding />, { locale });
  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual(headings[locale]);
});

it("greets in Vietnamese and leads to a practice session", () => {
  renderWithIntl(<RoleCueLanding />, { locale: "vi" });
  expect(
    screen.getByRole("heading", { level: 1, name: "Sẵn sàng bước vào." }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Bắt đầu ngay" })).toHaveAttribute(
    "href",
    "/interviews/new/job-description",
  );
  const nav = screen.getByRole("navigation", { name: "Điều hướng chính" });
  expect(within(nav).getByRole("link", { name: "Cách luyện" })).toHaveAttribute(
    "href",
    "#how",
  );
});

it("shows the app in the language of the page", () => {
  const { container } = renderWithIntl(<RoleCueLanding />, { locale: "vi" });
  const pictures = [...container.querySelectorAll("img")].map((image) =>
    decodeURIComponent(image.src),
  );
  expect(pictures.some((src) => src.includes("/landing/vi/role.webp"))).toBe(
    true,
  );
  expect(pictures.some((src) => src.includes("/landing/en/"))).toBe(false);
});

it("keeps the interview in English and explains it in Vietnamese only", () => {
  const { unmount } = renderWithIntl(<RoleCueLanding />, { locale: "vi" });
  const question =
    "Transactions start to hang under heavy load. How would you fix it?";
  const meaning = "Giao dịch bị kẹt khi tải cao, bạn sửa thế nào?";
  expect(screen.getByText(question)).toHaveAttribute("lang", "en");
  expect(screen.getByText(meaning)).toBeInTheDocument();
  unmount();

  renderWithIntl(<RoleCueLanding />);
  expect(screen.getByText(question)).toBeInTheDocument();
  expect(screen.queryByText(meaning)).toBeNull();
});

import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionPage } from "@/features/recruiter/question-bank-v2/components/question-page";
import { qbankKeys } from "@/features/recruiter/question-bank-v2/api/qbank2";
import type {
  SearchResult,
  WorkItem,
} from "@/features/recruiter/question-bank-v2/api/types";
import { newClient, renderWithProviders, USER } from "./fixtures";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));
vi.mock(
  "@/features/recruiter/question-bank-v2/components/question-detail",
  () => ({
    QuestionDetail: ({ questionRef }: { questionRef: string }) => (
      <div data-testid="detail">{questionRef}</div>
    ),
  }),
);

const workItem = (n: number): WorkItem =>
  ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    key: `QB-${n}`,
    number: n,
    content: `Question ${n}`,
  }) as WorkItem;

const searchPage = (items: WorkItem[]): SearchResult => ({
  items,
  next_cursor: null,
  total: items.length,
  counts: { active: items.length },
});

beforeEach(() => vi.clearAllMocks());

describe("QuestionPage keyboard navigation", () => {
  it("navigates with [ and ] when cache stores a plain SearchResult", () => {
    const client = newClient();
    client.setQueryData(
      qbankKeys.search(USER.id, { filter: {}, page: { limit: 25, offset: 0 } }),
      searchPage([workItem(1), workItem(2), workItem(3)]),
    );
    renderWithProviders(<QuestionPage questionRef="QB-2" />, { client });

    expect(screen.getByTestId("detail")).toHaveTextContent("QB-2");

    fireEvent.keyDown(window, { key: "]" });
    expect(mocks.push).toHaveBeenCalledWith("/recruiter/question-bank/QB-3");

    fireEvent.keyDown(window, { key: "[" });
    expect(mocks.push).toHaveBeenCalledWith("/recruiter/question-bank/QB-1");
  });

  it("also supports InfiniteData search cache shapes and matching by id", () => {
    const second = workItem(2);
    const client = newClient();
    client.setQueryData(qbankKeys.search(USER.id, { filter: {} }), {
      pages: [searchPage([workItem(1), second]), searchPage([workItem(3)])],
      pageParams: [0, 2],
    });
    renderWithProviders(<QuestionPage questionRef={second.id} />, { client });

    fireEvent.keyDown(window, { key: "]" });
    expect(mocks.push).toHaveBeenCalledWith("/recruiter/question-bank/QB-3");
  });
});

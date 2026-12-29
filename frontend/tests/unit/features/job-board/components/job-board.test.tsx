import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { choosePlace } from "@tests/helpers/choose-place";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { JobBoard } from "@/features/job-board/components/job-board";
import {
  boardSearch,
  defaultBoardFilters,
  type BoardFilters,
} from "@/features/job-board/utils/board-filters";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  count: vi.fn(),
  detail: null as null | ((id: string) => Promise<unknown>),
  search: new URLSearchParams(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Cand",
    email: "cand@example.com",
    role: "candidate" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: (path: string, options: { params?: Record<string, unknown> }) =>
      mocks.detail && path !== "/job-board"
        ? mocks.detail(path.split("/").pop() ?? "")
        : options.params?.published_from
          ? mocks.count(path, options)
          : mocks.get(path, options),
  },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.search,
}));

const posting = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `33333333-3333-4333-8333-${String(i).padStart(12, "0")}`,
  title: `Posting ${i + 1}`,
  company_name: "Acme",
  location: "Hanoi",
  employment_type: "Full-time",
  salary_min: 10_000_000,
  salary_max: 20_000_000,
  salary_currency: "VND",
  seniority_level: "senior",
  created_at: "2026-10-12T08:00:00Z",
  ...extra,
});
const page = (
  items: ReturnType<typeof posting>[],
  total = items.length,
  offset = 0,
) => ({
  data: {
    success: true,
    data: { items, pagination: { limit: 20, offset, total } },
  },
});
const postings = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => posting(from + i));
function failure(status: number) {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: {
      success: false,
      error: { code: "INTERNAL_ERROR", message: "boom" },
    },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}
function mount(filters: BoardFilters = defaultBoardFilters) {
  mocks.search = new URLSearchParams(boardSearch(filters));
  return mountWithSearch();
}
// Renders with whatever mocks.search holds, for URLs that carry more than the filters.
function mountWithSearch() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(["auth", "me"], mocks.user);
  const tree = () => (
    <QueryClientProvider client={client}>
      <JobBoard />
    </QueryClientProvider>
  );
  const view = renderWithIntl(tree());
  // Simulates the URL changing (pushState or browser Back) and the page reading it again.
  const navigate = (next: BoardFilters) => {
    mocks.search = new URLSearchParams(boardSearch(next));
    view.rerender(tree());
  };
  return Object.assign(client, { navigate });
}
const disabledLink = (name: string) => {
  const link = screen.getByRole("link", { name });
  expect(link).toHaveAttribute("aria-disabled", "true");
  return link;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.count.mockReset();
  mocks.count.mockResolvedValue(page([], 0));
});

// Radix Select calls scrollIntoView when it opens; jsdom does not implement it.
if (!HTMLElement.prototype.scrollIntoView)
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: () => {},
  });

describe("JobBoard", () => {
  it("loads, then lists open postings with their public details", async () => {
    mocks.get.mockResolvedValue(
      page([
        posting(0),
        posting(1, {
          company_name: null,
          location: null,
          employment_type: null,
          salary_min: null,
          salary_max: null,
          salary_currency: "USD",
          seniority_level: "intern",
        }),
      ]),
    );
    mount();
    expect(screen.getByRole("status")).toHaveTextContent(
      /loading open job postings/i,
    );
    const list = await screen.findByRole("list", {
      name: "Open job postings, 1–2 of 2",
    });
    const [first, second] = within(list)
      .getAllByRole("listitem")
      .filter((item) => item.parentElement === list);
    expect(
      within(first).getByRole("link", { name: "Posting 1" }),
    ).toHaveAttribute("href", "/jobs/33333333-3333-4333-8333-000000000000");
    expect(first).toHaveTextContent("Acme");
    expect(first).toHaveTextContent("Hanoi");
    expect(first).toHaveTextContent("Full-time");
    expect(first).toHaveTextContent("Senior");
    expect(first).toHaveTextContent("10,000,000 – 20,000,000 VND");
    expect(second).toHaveTextContent("Intern");
    expect(second).not.toHaveTextContent("Acme");
    expect(mocks.get).toHaveBeenCalledWith("/job-board", {
      params: { limit: 20, offset: 0 },
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByText("Showing 1–2 of 2")).toBeInTheDocument();
    disabledLink("Previous");
    // A disabled page link stays a link, so keyboard focus is not dropped, and does nothing.
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(disabledLink("Next"));
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
    // The board has no apply action; that lives on the detail page.
    expect(
      screen.queryByRole("button", { name: /apply/i }),
    ).not.toBeInTheDocument();
  });

  it("does not render skill tags on job cards and lets the search bar fill the filter row", async () => {
    mocks.get.mockResolvedValue(
      page([
        posting(0, {
          top_skills: ["AWS", "Docker", "Go", "Kafka", "PostgreSQL"],
          required_skill_count: 7,
        }),
        posting(1),
      ]),
    );
    mount();
    await screen.findByRole("link", { name: "Posting 1" });
    expect(
      screen.queryByRole("list", { name: "Skills" }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getByLabelText("Job title, company, or skill")
        .closest('[data-slot="input-group"]'),
    ).toHaveClass("sm:max-w-none");
  });

  describe("saved jobs", () => {
    beforeEach(() => window.localStorage.clear());
    afterEach(() => {
      window.localStorage.clear();
      mocks.detail = null;
    });

    it("saves a job from its card and takes it out again", async () => {
      mocks.get.mockResolvedValue(page(postings(0, 2)));
      mount();
      const save = await screen.findByRole("button", {
        name: "Save Posting 1",
      });
      expect(save).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(save);
      expect(
        screen.getByRole("radio", { name: "Saved jobs (1)" }),
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", {
          name: "Remove Posting 1 from saved jobs",
        }),
      );
      expect(
        screen.getByRole("radio", { name: "Saved jobs" }),
      ).toBeInTheDocument();
    });

    it("lists the saved jobs without searching, and says when one has closed", async () => {
      const [open, closed] = [posting(1), posting(2)];
      window.localStorage.setItem(
        `rolecue:jobs:${mocks.user.id}`,
        JSON.stringify({ saved: [open.id, closed.id] }),
      );
      mocks.detail = vi.fn((id: string) =>
        id === open.id
          ? Promise.resolve({
              data: {
                success: true,
                data: {
                  ...open,
                  company_website: null,
                  interview_duration: 30,
                  raw_text: "JD",
                  requirements: [
                    { name: "Go", target: "tool", type: "required" },
                  ],
                  already_applied: false,
                },
              },
            })
          : Promise.reject(failure(404)),
      );
      mocks.search = new URLSearchParams("view=saved");
      mountWithSearch();
      expect(
        await screen.findByRole("link", { name: "Posting 2" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Viewed")).toBeNull();
      expect(
        await screen.findByText("This job is no longer open."),
      ).toBeInTheDocument();
      expect(screen.queryByRole("search")).toBeNull();
      expect(mocks.get).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
      expect(screen.queryByText("This job is no longer open.")).toBeNull();
    });

    it("explains how to save when nothing is saved", async () => {
      mocks.search = new URLSearchParams("view=saved");
      mountWithSearch();
      expect(
        await screen.findByRole("heading", { name: "No saved jobs yet" }),
      ).toBeInTheDocument();
    });
  });

  describe("on a wide screen", () => {
    const original = window.matchMedia;
    beforeEach(() => {
      window.matchMedia = (query: string) =>
        ({
          ...original(query),
          matches: query === "(min-width: 1024px)",
        }) as MediaQueryList;
      mocks.detail = vi.fn((id: string) =>
        Promise.resolve({
          data: {
            success: true,
            data: {
              ...posting(Number(id.slice(-12))),
              company_website: null,
              interview_duration: 30,
              raw_text: "JD",
              requirements: [],
              already_applied: false,
            },
          },
        }),
      );
    });
    afterEach(() => {
      window.matchMedia = original;
      mocks.detail = null;
    });

    it("opens the first posting beside the list when none is selected", async () => {
      mocks.get.mockResolvedValue(page(postings(0, 2)));
      mount();
      const panel = await screen.findByRole("complementary", {
        name: "Selected job posting",
      });
      expect(
        await within(panel).findByRole("heading", {
          level: 2,
          name: "Posting 1",
        }),
      ).toBeInTheDocument();
      const [first] = within(
        screen.getByRole("list", { name: /Open job postings/ }),
      )
        .getAllByRole("listitem")
        .filter((item) => item.hasAttribute("aria-current"));
      expect(first).toHaveTextContent("Posting 1");
    });

    it("selects a posting in the URL instead of leaving the board", async () => {
      mocks.get.mockResolvedValue(page(postings(0, 2)));
      mount({ ...defaultBoardFilters, search: "Go" });
      const push = vi.spyOn(window.history, "pushState");
      fireEvent.click(await screen.findByRole("link", { name: "Posting 2" }));
      expect(push).toHaveBeenCalledWith(
        null,
        "",
        "/jobs?q=Go&job=33333333-3333-4333-8333-000000000001",
      );
      push.mockRestore();
    });

    it("shows the posting named in the URL", async () => {
      mocks.get.mockResolvedValue(page(postings(0, 2)));
      mocks.search = new URLSearchParams(
        "job=33333333-3333-4333-8333-000000000001",
      );
      mountWithSearch();
      const panel = await screen.findByRole("complementary", {
        name: "Selected job posting",
      });
      expect(
        await within(panel).findByRole("heading", { name: "Posting 2" }),
      ).toBeInTheDocument();
    });
  });

  it("sends filters to the API and keeps them in page and detail links", async () => {
    mocks.get.mockResolvedValue(page(postings(20, 20), 45, 20));
    mount({ search: "Go", location: "Seoul", type: "Full-time", page: 2 });
    await screen.findByText("Showing 21–40 of 45");
    expect(mocks.get).toHaveBeenCalledWith("/job-board", {
      params: {
        limit: 20,
        offset: 20,
        search: "Go",
        location: "Seoul",
        employment_type: "Full-time",
      },
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/jobs?q=Go&location=Seoul&type=Full-time&page=3",
    );
    expect(screen.getByRole("link", { name: "Previous" })).toHaveAttribute(
      "href",
      "/jobs?q=Go&location=Seoul&type=Full-time",
    );
    const href = screen
      .getByRole("link", { name: "Posting 21" })
      .getAttribute("href")!;
    const url = new URL(href, "http://localhost");
    expect(url.pathname).toBe("/jobs/33333333-3333-4333-8333-000000000020");
    expect(url.searchParams.get("back")).toBe(
      "q=Go&location=Seoul&type=Full-time&page=2",
    );
    expect(screen.getByLabelText("Job title, company, or skill")).toHaveValue(
      "Go",
    );
    // A place the list does not have, from a link, still shows what the results are filtered by.
    expect(
      screen.getByRole("combobox", { name: "Location" }),
    ).toHaveTextContent("Seoul");
    expect(
      screen.getByRole("combobox", { name: "Employment type" }),
    ).toHaveTextContent("Full-time");
  });

  it("keeps the counts true to the results on screen while the next page loads", async () => {
    mocks.get
      .mockResolvedValueOnce(page(postings(0, 20), 25))
      .mockReturnValueOnce(new Promise(() => {}));
    const board = mount();
    await screen.findByText("Showing 1–20 of 25");
    board.navigate({ ...defaultBoardFilters, page: 2 });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Loading job postings…",
    );
    expect(screen.getByText("Showing 1–20 of 25")).toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: /Open job postings/ }),
    ).toHaveAttribute("aria-busy", "true");
    disabledLink("Next");
    disabledLink("Previous");
  });

  it("does not show an old empty result as the answer to a new search", async () => {
    mocks.get
      .mockResolvedValueOnce(page([]))
      .mockReturnValueOnce(new Promise(() => {}));
    const board = mount({ ...defaultBoardFilters, search: "Rust" });
    await screen.findByText("No open postings match your search.");
    board.navigate({ ...defaultBoardFilters, search: "Go" });
    expect(await screen.findByRole("status")).toHaveTextContent(
      /loading open job postings/i,
    );
    expect(
      screen.queryByText("No open postings match your search."),
    ).not.toBeInTheDocument();
  });

  it("follows the URL when the browser goes back to earlier filters", async () => {
    mocks.get
      .mockResolvedValueOnce(page([posting(0)]))
      .mockResolvedValueOnce(page([posting(1)]));
    const board = mount({ ...defaultBoardFilters, search: "Go" });
    expect(
      await screen.findByLabelText("Job title, company, or skill"),
    ).toHaveValue("Go");
    board.navigate(defaultBoardFilters);
    expect(
      await screen.findByRole("link", { name: "Posting 2" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Job title, company, or skill")).toHaveValue(
      "",
    );
    expect(mocks.get).toHaveBeenLastCalledWith("/job-board", {
      params: { limit: 20, offset: 0 },
      signal: expect.any(AbortSignal),
    });
  });

  it("submits trimmed filters to the URL and resets the page", async () => {
    mocks.get.mockResolvedValue(page([posting(0)], 45));
    mount({ ...defaultBoardFilters, page: 3 });
    fireEvent.change(
      await screen.findByLabelText("Job title, company, or skill"),
      {
        target: { value: "  Go dev " },
      },
    );
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.submit(screen.getByLabelText("Job title, company, or skill"));
    expect(push).toHaveBeenLastCalledWith(null, "", "/jobs?q=Go+dev");
    // A place is applied as soon as it is chosen, together with what is typed.
    await choosePlace("Đà Nẵng");
    expect(push).toHaveBeenLastCalledWith(
      null,
      "",
      `/jobs?q=Go+dev&location=${encodeURIComponent("Đà Nẵng").replace("%20", "+")}`,
    );
    push.mockRestore();
  });

  it("applies a picked filter at once, keeping what is typed", async () => {
    mocks.get.mockResolvedValue(page([posting(0)], 45));
    mount({ ...defaultBoardFilters, page: 3 });
    fireEvent.change(
      await screen.findByLabelText("Job title, company, or skill"),
      { target: { value: "  Go dev " } },
    );
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Employment type" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "Full-time" }),
      { key: "Enter" },
    );
    expect(push).toHaveBeenCalledWith(
      null,
      "",
      "/jobs?q=Go+dev&type=Full-time",
    );
    push.mockRestore();
  });

  describe("salary filter", () => {
    const usd = {
      ...defaultBoardFilters,
      salaryCurrency: "USD" as const,
      minSalary: "2000",
      sort: "salary_desc" as const,
    };
    const combobox = (name: string) => screen.getByRole("combobox", { name });
    async function open(name: string) {
      fireEvent.keyDown(combobox(name), { key: "ArrowDown" });
      return (await screen.findAllByRole("option")).map(
        (option) => option.textContent,
      );
    }
    // The salary popover holds a currency toggle, a minimum-salary slider, and Reset/Apply actions.
    async function choose(currency: "USD" | "VND", steps: number) {
      fireEvent.click(screen.getByRole("button", { name: /^Salary:/ }));
      const currencyGroup = await screen.findByRole("group", {
        name: "Currency",
      });
      fireEvent.click(within(currencyGroup).getByRole("button", { name: currency }));
      const slider = screen.getByRole("slider");
      for (let i = 0; i < steps; i++) {
        fireEvent.keyDown(slider, { key: "ArrowRight" });
      }
      const push = vi.spyOn(window.history, "pushState");
      fireEvent.click(screen.getByRole("button", { name: "Apply" }));
      const url = push.mock.calls.at(-1)?.[2];
      push.mockRestore();
      return url;
    }

    it("offers no salary order until a currency is chosen, and says so", async () => {
      mocks.get.mockResolvedValue(page([posting(0)]));
      mount();
      await screen.findByRole("link", { name: "Posting 1" });
      await open("Sort by");
      expect(
        screen.getByRole("option", {
          name: "Highest salary (choose a currency first)",
        }),
      ).toHaveAttribute("aria-disabled", "true");
    });

    it("applies the currency and slider minimum only when Apply is clicked, and supports Reset", async () => {
      mocks.get.mockResolvedValue(page([posting(0)]));
      mount({ ...defaultBoardFilters, page: 3 });
      await screen.findByRole("link", { name: "Posting 1" });
      // 4 steps of $500 = $2,000.
      expect(await choose("USD", 4)).toBe(
        "/jobs?salaryCurrency=USD&minSalary=2000",
      );
      cleanup();
      mount();
      await screen.findByRole("link", { name: "Posting 1" });
      expect(await choose("VND", 0)).toBe("/jobs?salaryCurrency=VND");
    });

    it("does not filter when dragging the slider or closing without Apply, and resets on Reset", async () => {
      mocks.get.mockResolvedValue(page([posting(0)]));
      mount(usd);
      await screen.findByRole("link", { name: "Posting 1" });
      const push = vi.spyOn(window.history, "pushState");
      fireEvent.click(screen.getByRole("button", { name: /^Salary:/ }));
      const slider = await screen.findByRole("slider");
      fireEvent.keyDown(slider, { key: "ArrowRight" });
      // Moving the slider updates the preview only, without pushing a URL change.
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByText("From $2,500")).toBeInTheDocument();
      // Reset clears the salary filter and closes the popover.
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect(push).toHaveBeenCalledWith(null, "", "/jobs");
      push.mockRestore();
    });

    it("sends the currency, the amount and the salary sort", async () => {
      mocks.get.mockResolvedValue(page([posting(0)]));
      mount(usd);
      await screen.findByRole("link", { name: "Posting 1" });
      expect(mocks.get).toHaveBeenCalledWith("/job-board", {
        params: {
          limit: 20,
          offset: 0,
          salary_currency: "USD",
          min_salary: 2000,
          sort: "salary_desc",
        },
        signal: expect.any(AbortSignal),
      });
      expect(
        screen.getByRole("button", { name: "Salary: From $2,000" }),
      ).toHaveClass("border-brand-primary/40");
      expect(combobox("Sort by")).toHaveTextContent("Highest salary");
      const push = vi.spyOn(window.history, "pushState");
      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(push).toHaveBeenCalledWith(null, "", "/jobs");
      push.mockRestore();
    });

    it("keeps the salary order with another currency, and drops it with none", async () => {
      mocks.get.mockResolvedValue(page([posting(0)]));
      mount(usd);
      await screen.findByRole("link", { name: "Posting 1" });
      const push = vi.spyOn(window.history, "pushState");
      fireEvent.click(
        screen.getByRole("button", { name: /^Remove.*From \$2,000/ }),
      );
      expect(push).toHaveBeenCalledWith(null, "", "/jobs");
      push.mockRestore();
      expect(await choose("VND", 0)).toBe(
        "/jobs?salaryCurrency=VND&sort=salary_desc",
      );
    });

    it("opens an old link with an amount and no currency on all postings", async () => {
      mocks.get.mockResolvedValue(page([posting(0)]));
      mocks.search = new URLSearchParams("minSalary=10000000&sort=salary_desc");
      mountWithSearch();
      await screen.findByRole("link", { name: "Posting 1" });
      expect(mocks.get).toHaveBeenCalledWith("/job-board", {
        params: { limit: 20, offset: 0 },
        signal: expect.any(AbortSignal),
      });
      expect(
        screen.queryByRole("button", { name: "Clear filters" }),
      ).not.toBeInTheDocument();
    });
  });

  it("keeps an over-long draft off the URL when a dropdown filter changes", async () => {
    mocks.get.mockResolvedValue(page([posting(0)], 45));
    mount({ ...defaultBoardFilters, search: "Go dev" });
    fireEvent.change(
      await screen.findByLabelText("Job title, company, or skill"),
      { target: { value: "x".repeat(201) } },
    );
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Employment type" }),
      { key: "ArrowDown" },
    );
    fireEvent.keyDown(
      await screen.findByRole("option", { name: "Full-time" }),
      { key: "Enter" },
    );
    expect(push).toHaveBeenCalledWith(
      null,
      "",
      "/jobs?q=Go+dev&type=Full-time",
    );
    push.mockRestore();
  });

  it("blocks a filter longer than the API allows", async () => {
    mocks.get.mockResolvedValue(page([]));
    mount();
    const search = await screen.findByLabelText("Job title, company, or skill");
    fireEvent.change(search, { target: { value: "x".repeat(201) } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      /200 characters or fewer/,
    );
    expect(search).toHaveAttribute("aria-invalid", "true");
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.submit(search);
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it("shows a first-time empty state without a clear action", async () => {
    mocks.get.mockResolvedValue(page([]));
    mount();
    expect(
      await screen.findByText("There are no open job postings yet."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /clear/i }),
    ).not.toBeInTheDocument();
  });

  it("shows a filtered empty state with a way to clear the search", async () => {
    mocks.get.mockResolvedValue(page([]));
    mount({ ...defaultBoardFilters, type: "Contract" });
    expect(
      await screen.findByText("No open postings match your search."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear filters" })).toHaveAttribute(
      "href",
      "/jobs",
    );
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(push).toHaveBeenCalledWith(null, "", "/jobs");
    push.mockRestore();
  });

  it("offers the first page when the page is past the end", async () => {
    mocks.get.mockResolvedValue(page([], 30, 80));
    mount({ ...defaultBoardFilters, page: 5 });
    expect(
      await screen.findByText("This page is past the end of the list."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to the first page" }),
    ).toHaveAttribute("href", "/jobs");
  });

  it("shows an error with a retry", async () => {
    mocks.get
      .mockRejectedValueOnce(failure(500))
      .mockResolvedValueOnce(page([posting(0)]));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't load the job board/i,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("link", { name: "Posting 1" }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("surfaces a drifted contract as an error instead of rendering it", async () => {
    mocks.get.mockResolvedValue(
      page([posting(0, { seniority_level: undefined as unknown as string })]),
    );
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't load the job board/i,
    );
  });

  it.each([401, 403])(
    "treats %s as an access problem and re-checks the session",
    async (status) => {
      mocks.get.mockRejectedValue(failure(status));
      const client = mount();
      const invalidate = vi.spyOn(client, "invalidateQueries");
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /don't have access to the job board/i,
      );
      await waitFor(() =>
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ["auth", "me"] }),
      );
      expect(
        screen.queryByRole("button", { name: "Try again" }),
      ).not.toBeInTheDocument();
    },
  );

  it("adds visible focus rings on posting links and the search field", async () => {
    mocks.get.mockResolvedValue(
      page([posting(0, { top_skills: ["Go"], required_skill_count: 1 })]),
    );
    mount();

    const postingLink = await screen.findByRole("link", { name: "Posting 1" });
    expect(postingLink).toHaveClass("focus-visible:ring-3");

    const searchInput = screen.getByLabelText("Job title, company, or skill");
    expect(searchInput.closest("[data-slot=input-group]")).not.toBeNull();
  });

  it("highlights active filter pills and offers a practice link on an unfiltered empty board", async () => {
    mocks.get.mockResolvedValue(page([]));
    const first = mount({ ...defaultBoardFilters, level: "senior" });
    const levelTrigger = await screen.findByRole("combobox", {
      name: "Seniority level",
    });
    expect(levelTrigger).toHaveClass("border-brand-primary/40");
    // The pill in force is also the way out of it.
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(
      screen.getByRole("button", { name: "Remove filter: Senior" }),
    );
    expect(push).toHaveBeenCalledWith(null, "", "/jobs");
    push.mockRestore();

    first.navigate(defaultBoardFilters);
    expect(
      await screen.findByRole("link", { name: "Practice interviews" }),
    ).toHaveAttribute("href", "/interviews");
  });

  it("follows the typing after a rest, keeps the field, and leaves one step in the history", async () => {
    mocks.get.mockResolvedValue(page(postings(0, 2), 2));
    const board = mount();
    expect(await screen.findByText("2 jobs")).toBeInTheDocument();
    const replace = vi.spyOn(window.history, "replaceState");
    const push = vi.spyOn(window.history, "pushState");
    const field = screen.getByLabelText("Job title, company, or skill");
    fireEvent.change(field, { target: { value: "pla" } });
    fireEvent.change(field, { target: { value: "platform " } });
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(null, "", "/jobs?q=platform"),
    );
    expect(replace).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
    // The address catching up does not touch what is being typed; Back does.
    board.navigate({ ...defaultBoardFilters, search: "platform" });
    expect(field).toHaveValue("platform ");
    board.navigate(defaultBoardFilters);
    expect(field).toHaveValue("");
    replace.mockRestore();
    push.mockRestore();
  });
});

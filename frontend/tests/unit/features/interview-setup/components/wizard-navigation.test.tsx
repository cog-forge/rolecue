import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { WizardNavigation } from "@/features/interview-setup/components/wizard-navigation";
import * as history from "@/features/interview-setup/api/setup-catalog";
import { IntlWrapper } from "@tests/helpers/intl";
import { envelope, practiceView, profileId } from "../saved-setup-fixtures";

const mocks = vi.hoisted(() => ({ pathname: "", search: "", get: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(mocks.search),
}));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => ({ id: "11111111-1111-4111-8111-111111111111" }),
}));

const mount = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <IntlWrapper locale="en">
        <WizardNavigation />
      </IntlWrapper>
    </QueryClientProvider>,
  );
const steps = () =>
  within(
    screen.getByRole("navigation", { name: "Interview creation steps" }),
  ).getAllByRole("listitem");

beforeEach(() => {
  mocks.pathname = "/interviews/new/setup";
  mocks.search = "";
  mocks.get.mockReset();
  vi.restoreAllMocks();
});

// What the preflight reads: the saved setup of the Role Profile, and the list of unfinished interviews.
function answer(view: ReturnType<typeof practiceView>) {
  mocks.get.mockImplementation((path: string) =>
    path === "/interviews"
      ? Promise.resolve(
          envelope({ items: [], total: 0, page: 1, page_size: 100 }),
        )
      : Promise.resolve(envelope(view)),
  );
}

it("has three steps and locks the later ones until a Role Profile is chosen", () => {
  mount();
  expect(steps().map((step) => step.textContent)).toEqual([
    "1Role & topic (current step)",
    "2Interviewer & room Choose a Role Profile first.",
    "3Check & start Choose a Role Profile first.",
  ]);
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("marks a step done only when the choice behind it was made", () => {
  mocks.pathname = "/interviews/new/preflight";
  mount();
  // A deep link to the last step without a Role Profile completes nothing.
  expect(steps()[0]).toHaveTextContent("1Role & topic");
  expect(steps()[1]).toHaveTextContent("2Interviewer & room");
  expect(mocks.get).not.toHaveBeenCalled();
});

it("leaves the interviewer step open while the saved setup has no interviewer", async () => {
  mocks.pathname = "/interviews/new/preflight";
  mocks.search = `roleProfileId=${profileId}`;
  answer(practiceView());
  mount();
  await waitFor(() =>
    expect(mocks.get).toHaveBeenCalledWith(
      `/interview-setups/practice/${profileId}`,
      expect.anything(),
    ),
  );
  expect(steps()[0]).toHaveTextContent(/^Role & topic \(done\)$/);
  expect(steps()[1]).toHaveTextContent(/^2Interviewer & room$/);
});

it("completes the interviewer step once the interviewer, voice and room are saved", async () => {
  mocks.pathname = "/interviews/new/preflight";
  mocks.search = `roleProfileId=${profileId}`;
  // A blocker without a field is about the Role Profile, not about this step.
  answer(practiceView({ blockers: [{ code: "question_bank_not_ready" }] }));
  mount();
  await waitFor(() =>
    expect(steps()[1]).toHaveTextContent(/^Interviewer & room \(done\)$/),
  );
});

it("completes the interviewer step of an interview that already started", async () => {
  mocks.pathname = "/interviews/new/preflight";
  mocks.search = `roleProfileId=${profileId}`;
  answer(practiceView());
  vi.spyOn(history, "useUnfinishedPractice").mockReturnValue({
    data: new Map([[profileId, {}]]),
  } as unknown as ReturnType<typeof history.useUnfinishedPractice>);
  mount();
  expect(steps()[1]).toHaveTextContent(/^Interviewer & room \(done\)$/);
});

it("links every step and keeps the choices once a Role Profile is chosen", () => {
  mocks.pathname = "/interviews/new/interviewer";
  mocks.search = `roleProfileId=${profileId}`;
  mount();
  expect(steps()[0]).toHaveTextContent(/^Role & topic \(done\)$/);
  expect(screen.getByRole("link", { name: "Check & start" })).toHaveAttribute(
    "href",
    `/interviews/new/preflight?roleProfileId=${profileId}`,
  );
});

it.each(["/interviews/new/job-description", "/interviews/new/skills"])(
  "stays out of the side page %s",
  (pathname) => {
    mocks.pathname = pathname;
    mount();
    expect(screen.queryByRole("navigation")).toBeNull();
  },
);

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  useBankOptions,
  useBankPrefs,
} from "@/features/recruiter/question-bank-v2/hooks/use-bank-options";
import {
  option,
  optionSets,
  prefs,
  renderWithProviders,
  USER,
} from "./fixtures";

const mocks = vi.hoisted(() => ({
  getOptionSets: vi.fn(),
  getPreferences: vi.fn(),
}));
vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", async (orig) => ({
  ...(await orig<
    typeof import("@/features/recruiter/question-bank-v2/api/qbank2")
  >()),
  getOptionSets: mocks.getOptionSets,
  getPreferences: mocks.getPreferences,
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => USER,
}));

function Probe() {
  const bank = useBankOptions();
  const { prefs: p, loaded } = useBankPrefs();
  return (
    <ul>
      <li data-testid="loading">{String(bank.isLoading)}</li>
      <li data-testid="easy">{bank.label("difficulty", "easy")}</li>
      <li data-testid="hard">{bank.label("difficulty", "hard")}</li>
      <li data-testid="expert">{bank.label("difficulty", "expert")}</li>
      <li data-testid="ghost">{bank.label("difficulty", "ghost_value")}</li>
      <li data-testid="empty">[{bank.label("difficulty", null)}]</li>
      <li data-testid="color">
        {bank.color("difficulty", "expert") ?? "none"}
      </li>
      <li data-testid="pick">
        {bank
          .pickable("difficulty")
          .map((o) => o.key)
          .join(",")}
      </li>
      <li data-testid="pick-keep">
        {bank
          .pickable("difficulty", "hard")
          .map((o) => o.key)
          .join(",")}
      </li>
      <li data-testid="status-medium">{bank.label("status", "ready")}</li>
      <li data-testid="level">{bank.label("seniority", "lvl-mid")}</li>
      <li data-testid="reason">{bank.label("archive_reason", "too_easy")}</li>
      <li data-testid="loaded">{String(loaded)}</li>
      <li data-testid="page">{p.view.page_size}</li>
    </ul>
  );
}

function sets() {
  return optionSets({
    difficulty: [
      option("difficulty", "easy", "Easy"),
      option("difficulty", "hard", "Brutal", {
        default_name: "Hard",
        hidden: true,
        position: 10,
        customized: true,
      }),
      option("difficulty", "expert", "Expert", {
        system: false,
        color: "#7c3aed",
        position: 20,
      }),
    ],
    seniority: [option("seniority", "lvl-mid", "mid", { default_name: "mid" })],
    archive_reason: [option("archive_reason", "too_easy", "Too easy")],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getOptionSets.mockResolvedValue(sets());
  mocks.getPreferences.mockResolvedValue(
    prefs({
      view: {
        page_size: 50,
        sort_field: "updated",
        sort_dir: "desc",
        columns: [],
      },
    }),
  );
});

describe("useBankOptions", () => {
  it("translates built-in values that keep their name, and shows typed names as typed", async () => {
    renderWithProviders(<Probe />);
    await vi.waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false"),
    );
    expect(screen.getByTestId("loaded")).toBeInTheDocument();
    expect(screen.getByTestId("easy")).toHaveTextContent("Easy");
    expect(screen.getByTestId("hard")).toHaveTextContent("Brutal"); // renamed by the account
    expect(screen.getByTestId("expert")).toHaveTextContent("Expert"); // custom
    expect(screen.getByTestId("status-medium")).toHaveTextContent("Ready");
    expect(screen.getByTestId("level")).toHaveTextContent("Mid-level"); // level names are translated by their default name
    expect(screen.getByTestId("reason")).toHaveTextContent("Too easy");
  });

  it("follows the interface language for built-in values only", async () => {
    renderWithProviders(<Probe />, { locale: "vi" });
    await vi.waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false"),
    );
    expect(screen.getByTestId("easy")).toHaveTextContent("Dễ");
    expect(screen.getByTestId("hard")).toHaveTextContent("Brutal");
    expect(screen.getByTestId("expert")).toHaveTextContent("Expert");
    expect(screen.getByTestId("level")).toHaveTextContent("Middle");
    expect(screen.getByTestId("reason")).toHaveTextContent("Quá dễ");
  });

  it("never fails on a key no list knows", async () => {
    renderWithProviders(<Probe />);
    await vi.waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false"),
    );
    expect(screen.getByTestId("ghost")).toHaveTextContent("Ghost value");
    expect(screen.getByTestId("empty")).toHaveTextContent("[]");
  });

  it("exposes colours and the pickable subset", async () => {
    renderWithProviders(<Probe />);
    await vi.waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false"),
    );
    expect(screen.getByTestId("color")).toHaveTextContent("#7c3aed");
    expect(screen.getByTestId("pick")).toHaveTextContent("easy,expert");
    expect(screen.getByTestId("pick-keep")).toHaveTextContent(
      "easy,hard,expert",
    );
  });

  it("is empty and not an error while the lists load", () => {
    mocks.getOptionSets.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<Probe />);
    expect(screen.getByTestId("loading")).toHaveTextContent("true");
    expect(screen.getByTestId("pick")).toHaveTextContent("");
    expect(screen.getByTestId("loaded")).toHaveTextContent("false");
    // preferences fall back to the built-in defaults until they arrive
    expect(screen.getByTestId("page")).toHaveTextContent("25");
  });

  it("uses the saved page size once preferences load", async () => {
    renderWithProviders(<Probe />);
    await vi.waitFor(() =>
      expect(screen.getByTestId("page")).toHaveTextContent("50"),
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { BusinessSettings } from "@/features/admin/business-settings/components/business-settings";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Admin",
    email: "admin@example.com",
    role: "admin" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, put: mocks.put },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const defaults = {
  practice_price_coins: 5,
  inventory_slot_price_coins: 1,
  interview_slot_price_coins: 1,
  marketplace_min_price_coins: 1,
  marketplace_max_price_coins: 1_000_000,
  core_questions: 8,
  follow_ups_per_question: 1,
  question_bank_size: 50,
  min_questions_per_topic: 5,
  abandoned_session_minutes: 15,
  stale_recording_grace_minutes: 5,
  reusable_question_bank_limit: 100,
  max_active_job_postings: 20,
  daily_ai_actions_limit: 100,
  clarifications_per_question: 2,
  clarifications_per_session: 8,
  adaptive_interview: true,
  voice_interrupt_enabled: false,
};
const bounds = {
  practice_price_coins: { min: 0, max: 1000 },
  inventory_slot_price_coins: { min: 1, max: 1000 },
  interview_slot_price_coins: { min: 1, max: 1000 },
  marketplace_min_price_coins: { min: 1, max: 1_000_000 },
  marketplace_max_price_coins: { min: 1, max: 1_000_000 },
  core_questions: { min: 1, max: 20 },
  follow_ups_per_question: { min: 0, max: 3 },
  question_bank_size: { min: 5, max: 100 },
  min_questions_per_topic: { min: 5, max: 20 },
  abandoned_session_minutes: { min: 1, max: 1440 },
  stale_recording_grace_minutes: { min: 1, max: 60 },
  reusable_question_bank_limit: { min: 1, max: 50_000 },
  max_active_job_postings: { min: 1, max: 1000 },
  daily_ai_actions_limit: { min: 1, max: 100_000 },
  clarifications_per_question: { min: 0, max: 5 },
  clarifications_per_session: { min: 0, max: 50 },
};
const settings = (
  over: Partial<{
    version: number;
    values: typeof defaults;
    updated_at: string | null;
    updated_by_name: string;
  }> = {},
) => ({
  data: {
    success: true,
    data: {
      version: over.version ?? 0,
      values: over.values ?? defaults,
      defaults,
      bounds,
      updated_at: over.updated_at ?? null,
      updated_by_name: over.updated_by_name ?? "",
    },
  },
});
function failure(status: number, code: string, message = "message") {
  return new AxiosError("failure", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "Error",
    data: { success: false, error: { code, message } },
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  });
}
function mount(locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  client.setQueryData(["auth", "me"], mocks.user);
  renderWithIntl(
    <QueryClientProvider client={client}>
      <BusinessSettings />
    </QueryClientProvider>,
    { locale },
  );
}
const field = (label: RegExp) => screen.getByRole("textbox", { name: label });
const saveButton = () =>
  screen.getByRole("button", { name: /Save changes|Saving/ });
const type = (label: RegExp, value: string) =>
  fireEvent.change(field(label), { target: { value } });

beforeEach(() => {
  mocks.get.mockReset();
  mocks.put.mockReset();
});

describe("loading and access", () => {
  it("announces loading, then shows the startup values with their defaults and ranges", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading the business settings",
    );
    expect(await screen.findByText("Nothing saved yet")).toBeInTheDocument();
    expect(
      screen.getByText("The values below come from the startup configuration."),
    ).toBeVisible();
    expect(mocks.get).toHaveBeenCalledWith("/admin/business-settings", {
      signal: expect.any(AbortSignal),
    });
    expect(field(/^Practice interview/)).toHaveValue("5");
    expect(field(/^Core questions per interview/)).toHaveValue("8");
    expect(screen.getAllByText("Allowed 1–20").length).toBeGreaterThan(0);
    expect(screen.getAllByPlaceholderText("Default 8").length).toBeGreaterThan(
      0,
    );
    expect(screen.getByRole("heading", { name: "Prices" })).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Interview content" }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Session lifecycle" }),
    ).toBeVisible();
  });

  it("shows the saved version and who saved it", async () => {
    mocks.get.mockResolvedValue(
      settings({
        version: 3,
        updated_at: "2026-12-06T06:05:55Z",
        updated_by_name: "Ada Admin",
        values: { ...defaults, practice_price_coins: 7 },
      }),
    );
    mount();
    expect(await screen.findByText("Version 3")).toBeInTheDocument();
    expect(screen.getByText(/Saved by Ada Admin on/)).toBeInTheDocument();
    expect(field(/^Practice interview/)).toHaveValue("7");
  });

  it("spells out the side effects next to the settings that have them", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    await screen.findByText("Nothing saved yet");
    expect(screen.getByText("0 makes practice sessions free.")).toBeVisible();
    expect(
      screen.getByText(/A posting keeps the price it was funded at/),
    ).toBeVisible();
    expect(
      screen.getByText(/A bank approved earlier may not cover/),
    ).toBeVisible();
    expect(screen.getByText(/replace the startup configuration/)).toBeVisible();
  });

  it("says after how many weak answers an interview stops, and that a posting can differ", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    const stop = await screen.findByRole("switch", {
      name: "Stop early after weak answers",
    });
    expect(stop).toHaveAccessibleDescription(
      /when 3 core answers in a row are weak or off focus\. A job posting can set its own number/,
    );
  });

  it("offers a retry when loading fails", async () => {
    mocks.get.mockRejectedValueOnce(failure(500, "INTERNAL_ERROR"));
    mocks.get.mockResolvedValueOnce(settings());
    mount();
    expect(
      await screen.findByText("We couldn't load the business settings"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Nothing saved yet")).toBeInTheDocument();
  });

  it("shows the access message for a 403 and no form", async () => {
    mocks.get.mockRejectedValue(failure(403, "FORBIDDEN"));
    mount();
    expect(
      await screen.findByText("You don't have access to business settings"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
  });
});

describe("editing and saving", () => {
  it("keeps Save off until something changes, marks the changed field, and Discard restores", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    await screen.findByText("Nothing saved yet");
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText("No unsaved changes")).toBeInTheDocument();
    type(/^Practice interview/, "6");
    expect(saveButton()).toBeEnabled();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.getByText("Changed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(field(/^Practice interview/)).toHaveValue("5");
    expect(saveButton()).toBeDisabled();
  });

  it("shows field errors only after a save attempt, and focuses the first one", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    await screen.findByText("Nothing saved yet");
    type(/^Core questions per interview/, "25");
    // Out of range is said as it is typed; an empty box waits for Save.
    expect(
      screen.getByText("Enter a number from 1 to 20."),
    ).toBeInTheDocument();
    type(/^Practice interview/, "");
    expect(screen.queryByText("Enter a number.")).toBeNull();
    fireEvent.click(saveButton());
    expect(await screen.findByText("Enter a number.")).toBeInTheDocument();
    expect(
      screen.getByText("Enter a number from 1 to 20."),
    ).toBeInTheDocument();
    expect(field(/^Practice interview/)).toHaveFocus();
    expect(field(/^Practice interview/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("refuses a marketplace minimum above the maximum", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    await screen.findByText("Nothing saved yet");
    type(/^Marketplace minimum price/, "900");
    type(/^Marketplace maximum price/, "800");
    fireEvent.click(saveButton());
    expect(
      await screen.findByText(
        "The minimum price can't be above the maximum price.",
      ),
    ).toBeInTheDocument();
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("asks to confirm with each change, then saves the complete set against the loaded version", async () => {
    mocks.get.mockResolvedValue(settings({ version: 2 }));
    mocks.put.mockResolvedValue(
      settings({
        version: 3,
        updated_at: "2026-12-06T06:10:00Z",
        updated_by_name: "Admin",
        values: { ...defaults, practice_price_coins: 6, core_questions: 4 },
      }),
    );
    mount();
    await screen.findByText("Version 2");
    type(/^Practice interview/, "6");
    type(/^Core questions per interview/, " 4 ");
    fireEvent.click(saveButton());

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Save these changes?")).toBeVisible();
    const practice = within(dialog).getByRole("row", {
      name: "Practice interview 5 6",
    });
    const coreQuestions = within(dialog).getByRole("row", {
      name: "Core questions per interview 8 4",
    });
    expect(practice).toBeVisible();
    expect(coreQuestions).toBeVisible();
    expect(mocks.put).not.toHaveBeenCalled();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() => expect(mocks.put).toHaveBeenCalledTimes(1));
    expect(mocks.put).toHaveBeenCalledWith("/admin/business-settings", {
      expected_version: 2,
      // All eleven values travel together: the API refuses a partial set.
      values: { ...defaults, practice_price_coins: 6, core_questions: 4 },
    });
    expect(await screen.findByText("Version 3")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Saved as version 3.");
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field(/^Practice interview/)).toHaveValue("6");
    expect(saveButton()).toBeDisabled();
  });

  it("turns voice interruption on, confirms it and saves it with the other values (KAN-419)", async () => {
    mocks.get.mockResolvedValue(settings({ version: 2 }));
    mocks.put.mockResolvedValue(
      settings({
        version: 3,
        values: { ...defaults, voice_interrupt_enabled: true },
      }),
    );
    mount();
    await screen.findByText("Version 2");
    const toggle = screen.getByRole("switch", {
      name: "Voice interruption (practice)",
    });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(saveButton());

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("row", {
        name: "Voice interruption (practice) Off On",
      }),
    ).toBeVisible();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    await waitFor(() => expect(mocks.put).toHaveBeenCalledTimes(1));
    expect(mocks.put).toHaveBeenCalledWith("/admin/business-settings", {
      expected_version: 2,
      values: { ...defaults, voice_interrupt_enabled: true },
    });
  });

  it("Keep editing closes the dialog without saving", async () => {
    mocks.get.mockResolvedValue(settings());
    mount();
    await screen.findByText("Nothing saved yet");
    type(/^Practice interview/, "6");
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.put).not.toHaveBeenCalled();
    expect(field(/^Practice interview/)).toHaveValue("6");
  });

  it("Use defaults asks for confirmation, then fills the defaults without saving anything", async () => {
    mocks.get.mockResolvedValue(
      settings({
        version: 1,
        values: { ...defaults, practice_price_coins: 9, core_questions: 3 },
      }),
    );
    mount();
    await screen.findByText("Version 1");
    fireEvent.click(screen.getByRole("button", { name: "Use defaults" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Use defaults" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(field(/^Practice interview/)).toHaveValue("5");
    expect(field(/^Core questions per interview/)).toHaveValue("8");
    expect(saveButton()).toBeEnabled();
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("says a newer version won, shows it, and preserves the Admin's unsaved edit", async () => {
    mocks.get.mockResolvedValueOnce(settings({ version: 2 }));
    mocks.put.mockRejectedValue(
      failure(409, "BUSINESS_SETTINGS_VERSION_CONFLICT"),
    );
    mocks.get.mockResolvedValue(
      settings({
        version: 3,
        updated_by_name: "Grace Admin",
        updated_at: "2026-12-06T07:00:00Z",
        values: { ...defaults, practice_price_coins: 8 },
      }),
    );
    mount();
    await screen.findByText("Version 2");
    type(/^Practice interview/, "6");
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Someone saved newer settings first",
    );
    expect(await screen.findByText("Version 3")).toBeInTheDocument();
    expect(field(/^Practice interview/)).toHaveValue("6");
  });

  it("keeps the form and shows an alert when the save fails for another reason", async () => {
    mocks.get.mockResolvedValue(settings());
    mocks.put.mockRejectedValue(failure(500, "INTERNAL_ERROR"));
    mount();
    await screen.findByText("Nothing saved yet");
    type(/^Practice interview/, "6");
    fireEvent.click(saveButton());
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save changes" }),
    );
    expect(await within(dialog).findByRole("alert")).toBeVisible();
    // The edit is still there once the dialog is closed.
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(field(/^Practice interview/)).toHaveValue("6");
  });
});

describe("locales", () => {
  it("renders the page in Vietnamese", async () => {
    mocks.get.mockResolvedValue(settings());
    mount("vi");
    expect(await screen.findByText("Chưa lưu lần nào")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Giá" })).toBeVisible();
    expect(
      screen.getByRole("textbox", { name: /^Phỏng vấn luyện tập/ }),
    ).toHaveValue("5");
    expect(screen.getAllByText("Cho phép 1–20").length).toBeGreaterThan(0);
  });
});

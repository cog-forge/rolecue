import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderWithIntl } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import { AdminEntitlements } from "@/features/admin/question-bank/components/admin-entitlements";

const mocks = vi.hoisted(() => ({
  getDefinitions: vi.fn(),
  getPlans: vi.fn(),
  setDefault: vi.fn(),
  setPlan: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/features/recruiter/question-bank-v2/api/qbank2", () => ({
  adminGetDefinitions: mocks.getDefinitions,
  adminGetPlans: mocks.getPlans,
  adminSetDefault: mocks.setDefault,
  adminSetPlan: mocks.setPlan,
}));

vi.mock("goey-toast", () => ({
  gooeyToast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

const sampleDefs = [
  {
    key: "qbank.max_active_questions",
    value_type: "int" as const,
    system_default: 100,
    min_value: 1,
    max_value: 10000,
    description: "Maximum active questions",
  },
  {
    key: "qbank.max_labels",
    value_type: "int" as const,
    system_default: 20,
    min_value: 1,
    max_value: 200,
    description: "Maximum labels",
  },
  {
    key: "qbank.ai_classify",
    value_type: "bool" as const,
    system_default: true,
    min_value: null,
    max_value: null,
    description: "AI classification",
  },
];

const samplePlans: Record<string, Record<string, number | boolean>> = {
  starter: { "qbank.max_labels": 10 },
  growth: { "qbank.max_labels": 50, "qbank.ai_classify": true },
};

function mount(locale: AppLocale = "en") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <AdminEntitlements />
    </QueryClientProvider>,
    { locale },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getDefinitions.mockResolvedValue(sampleDefs);
  mocks.getPlans.mockResolvedValue(samplePlans);
  mocks.setDefault.mockResolvedValue(undefined);
  mocks.setPlan.mockResolvedValue(undefined);
});

describe("AdminEntitlements", () => {
  it("announces loading while definitions are pending", () => {
    mocks.getDefinitions.mockReturnValue(new Promise(() => {}));
    mount();
    expect(
      screen.getByRole("status", { name: "Loading limits" }),
    ).toBeInTheDocument();
  });

  it("shows an error state with retry when loading fails", async () => {
    mocks.getDefinitions
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(sampleDefs);
    mount();
    expect(
      await screen.findByRole("heading", {
        name: "Could not load limits",
      }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Global limits" }),
    ).toBeVisible();
  });

  it("shows an empty state with refresh when no limits are configured", async () => {
    mocks.getDefinitions.mockResolvedValue([]);
    mount();
    expect(
      await screen.findByText("No entitlement limits configured"),
    ).toBeVisible();
    expect(mocks.getDefinitions).toHaveBeenCalledTimes(1);
    const emptyState = screen.getByRole("status", {
      name: "No entitlement limits configured",
    });
    fireEvent.click(
      within(emptyState).getByRole("button", { name: "Refresh" }),
    );
    await waitFor(() => expect(mocks.getDefinitions).toHaveBeenCalledTimes(2));
  });

  it("confirms global limit changes before saving and reverts when cancelled", async () => {
    mount();
    const input = await screen.findByRole("spinbutton", {
      name: "Maximum labels — Global limit",
    });
    fireEvent.change(input, { target: { value: "35" } });
    fireEvent.blur(input);

    const dialog = await screen.findByRole("dialog", {
      name: "Update global limit?",
    });
    expect(dialog).toHaveTextContent(
      "Change “Maximum labels” from 20 to 35? All accounts without an explicit override will use this limit.",
    );
    expect(mocks.setDefault).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(input).toHaveValue(20);
    expect(mocks.setDefault).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "35" } });
    fireEvent.blur(input);
    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(confirmDialog).getByRole("button", { name: "Save limit" }),
    );
    await waitFor(() =>
      expect(mocks.setDefault).toHaveBeenCalledWith("qbank.max_labels", 35),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Saved");
  });

  it("locks qbank.max_active_questions in defaults and links to Business Settings", async () => {
    mount();
    const lockedInput = await screen.findByRole("spinbutton", {
      name: "Maximum active questions — Global limit",
    });
    expect(lockedInput).toBeDisabled();
    expect(
      screen.getByRole("link", { name: "Edit in Business Settings" }),
    ).toHaveAttribute("href", "/admin/business-settings");
  });

  it("rejects out-of-range global limit values without calling the API", async () => {
    mount();
    const labelsInput = await screen.findByRole("spinbutton", {
      name: "Maximum labels — Global limit",
    });
    expect(labelsInput).toHaveValue(20);

    fireEvent.change(labelsInput, { target: { value: "999" } });
    fireEvent.blur(labelsInput);
    expect(mocks.setDefault).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Enter a value between 1 and 200.",
    );
    expect(labelsInput).toHaveValue(20);
  });

  it("renders translated headings and labels in Vietnamese", async () => {
    mount("vi");
    expect(
      await screen.findByRole("heading", { name: "Giới hạn chung" }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 1, name: "Giới hạn" }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Sửa trong Cấu hình nghiệp vụ" }),
    ).toHaveAttribute("href", "/admin/business-settings");
  });
});

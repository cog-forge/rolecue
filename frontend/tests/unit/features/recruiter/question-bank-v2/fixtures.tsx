import type { ReactElement, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { IntlWrapper } from "@tests/helpers/intl";
import type { AppLocale } from "@/lib/i18n/config";
import type {
  BankOption,
  BankPrefs,
  OptionKind,
  OptionSets,
} from "@/features/recruiter/question-bank-v2/api/types";
import { DEFAULT_PREFS } from "@/features/recruiter/question-bank-v2/utils/options";

export const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  role: "recruiter" as const,
};

export function option(
  kind: OptionKind,
  key: string,
  name: string,
  extra: Partial<BankOption> = {},
): BankOption {
  return {
    kind,
    key,
    name,
    default_name: name,
    color: "#2563eb",
    default_color: "#2563eb",
    description: null,
    position: 0,
    system: true,
    hidden: false,
    customized: false,
    usage: 0,
    ...extra,
  };
}

export function optionSets(over: Partial<OptionSets> = {}): OptionSets {
  return {
    status: [
      option("status", "draft", "Draft", {
        color: "#d97706",
        default_color: "#d97706",
      }),
      option("status", "ready", "Ready", {
        color: "#16a34a",
        default_color: "#16a34a",
        position: 10,
      }),
      option("status", "archived", "Archived", {
        color: "#6b7280",
        default_color: "#6b7280",
        position: 20,
      }),
    ],
    difficulty: [
      option("difficulty", "easy", "Easy", {
        color: "#16a34a",
        default_color: "#16a34a",
        usage: 4,
      }),
      option("difficulty", "medium", "Medium", {
        color: "#d97706",
        default_color: "#d97706",
        position: 10,
      }),
      option("difficulty", "hard", "Hard", {
        color: "#dc2626",
        default_color: "#dc2626",
        position: 20,
      }),
    ],
    question_type: [
      option("question_type", "conceptual", "Conceptual"),
      option("question_type", "practical", "Practical", { position: 10 }),
    ],
    seniority: [
      option("seniority", "00000000-0000-4000-8000-000000000002", "junior", {
        color: "#16a34a",
      }),
      option("seniority", "00000000-0000-4000-8000-000000000004", "senior", {
        color: "#7c3aed",
        position: 10,
      }),
    ],
    archive_reason: [
      option("archive_reason", "outdated", "Outdated"),
      option("archive_reason", "other", "Other", { position: 10 }),
    ],
    ...over,
  };
}

export function prefs(over: Partial<BankPrefs> = {}): BankPrefs {
  return { ...DEFAULT_PREFS, ...over };
}

export function newClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
}

export function Providers({
  children,
  locale = "en",
  client,
}: {
  children: ReactNode;
  locale?: AppLocale;
  client?: QueryClient;
}) {
  const qc = client ?? newClient();
  return (
    <IntlWrapper locale={locale}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </IntlWrapper>
  );
}

export function renderWithProviders(
  ui: ReactElement,
  opts: { locale?: AppLocale; client?: QueryClient } = {},
) {
  return render(ui, {
    wrapper: ({ children }) => <Providers {...opts}>{children}</Providers>,
  });
}

// Radix Select calls scrollIntoView when it opens; jsdom does not implement it.
export function polyfillSelect() {
  if (!HTMLElement.prototype.scrollIntoView)
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: () => {},
    });
  if (!HTMLElement.prototype.hasPointerCapture)
    Object.defineProperty(HTMLElement.prototype, "hasPointerCapture", {
      configurable: true,
      value: () => false,
    });
}

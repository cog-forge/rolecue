import { z } from "zod";
import { isAxiosError } from "axios";
import { apiClient } from "@/lib/api/client";
import { banRequestSchema, targetRequestSchema } from "../schemas/account-lock";
import { apiErrorMessage, type ErrorTranslator } from "@/lib/i18n/api-errors";

export const ACCOUNTS_PAGE_SIZE = 20;

const accountSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.email(),
    image: z.string().nullish(),
    role: z.string(),
    is_locked: z.boolean(),
    lock_reason: z.string().nullish(),
    lock_expires_at: z.coerce.date().nullish(),
    coin_balance: z.number().int().default(0),
    question_bank_active_count: z.number().int().nonnegative().default(0),
    question_bank_limit: z.number().int().positive().default(100),
    question_bank_custom_limit: z.number().int().positive().nullish(),
    question_bank_default_limit: z.number().int().positive().default(100),
    active_job_postings_count: z.number().int().nonnegative().default(0),
    max_active_job_postings_limit: z.number().int().positive().default(20),
    max_active_job_postings_custom: z.number().int().positive().nullish(),
    max_active_job_postings_default: z.number().int().positive().default(20),
    interview_slot_price_coins: z.number().int().positive().default(1),
    interview_slot_price_custom: z.number().int().positive().nullish(),
    interview_slot_price_default: z.number().int().positive().default(1),
    practice_price_coins: z.number().int().nonnegative().default(5),
    practice_price_custom: z.number().int().nonnegative().nullish(),
    practice_price_default: z.number().int().nonnegative().default(5),
    daily_ai_actions_limit: z.number().int().positive().default(100),
    daily_ai_actions_custom: z.number().int().positive().nullish(),
    daily_ai_actions_default: z.number().int().positive().default(100),
    plan_tier: z.string().nullish(),
    feature_flags: z.record(z.string(), z.boolean()).default({}),
    has_custom_config: z.boolean().default(false),
    created_at: z.coerce.date(),
    updated_at: z.coerce.date().nullish(),
    email_verified: z.boolean(),
  })
  .transform((account) => ({
    id: account.id,
    name: account.name,
    email: account.email,
    image: account.image,
    role: account.role,
    banned: account.is_locked,
    banReason: account.lock_reason,
    banExpires: account.lock_expires_at,
    coinBalance: account.coin_balance,
    questionBankActiveCount: account.question_bank_active_count,
    questionBankLimit: account.question_bank_limit,
    questionBankCustomLimit: account.question_bank_custom_limit ?? null,
    questionBankDefaultLimit: account.question_bank_default_limit,
    activeJobPostingsCount: account.active_job_postings_count,
    maxActiveJobPostingsLimit: account.max_active_job_postings_limit,
    maxActiveJobPostingsCustom: account.max_active_job_postings_custom ?? null,
    maxActiveJobPostingsDefault: account.max_active_job_postings_default,
    interviewSlotPriceCoins: account.interview_slot_price_coins,
    interviewSlotPriceCustom: account.interview_slot_price_custom ?? null,
    interviewSlotPriceDefault: account.interview_slot_price_default,
    practicePriceCoins: account.practice_price_coins,
    practicePriceCustom: account.practice_price_custom ?? null,
    practicePriceDefault: account.practice_price_default,
    dailyAiActionsLimit: account.daily_ai_actions_limit,
    dailyAiActionsCustom: account.daily_ai_actions_custom ?? null,
    dailyAiActionsDefault: account.daily_ai_actions_default,
    planTier: account.plan_tier ?? null,
    featureFlags: account.feature_flags ?? {},
    hasCustomConfig: account.has_custom_config,
    createdAt: account.created_at,
    updatedAt: account.updated_at,
    emailVerified: account.email_verified,
  }));
const listSchema = z.object({
  users: z.array(accountSchema),
  total: z.number().int().nonnegative(),
});
export type AdminAccount = z.infer<typeof accountSchema>;
export type AccountList = z.infer<typeof listSchema>;
export const accountFilters = z.enum([
  "all",
  "locked",
  "candidate",
  "recruiter",
  "admin",
]);
export const accountRoleFilters = z.enum([
  "all",
  "recruiter",
  "candidate",
  "admin",
]);
export const accountStatusFilters = z.enum(["all", "active", "locked"]);
export type AccountRoleFilter = z.infer<typeof accountRoleFilters>;
export type AccountStatusFilter = z.infer<typeof accountStatusFilters>;
export type AccountQuery = {
  offset: number;
  searchValue: string;
  filter: z.infer<typeof accountFilters>;
  role: AccountRoleFilter;
  status: AccountStatusFilter;
};
export const accountsKeys = {
  viewer: (viewerId: string) => ["auth", "admin-users", viewerId] as const,
  lists: (viewerId: string) =>
    [...accountsKeys.viewer(viewerId), "list"] as const,
  list: (viewerId: string, query: AccountQuery) =>
    [...accountsKeys.lists(viewerId), query] as const,
  detail: (viewerId: string, id: string) =>
    [...accountsKeys.viewer(viewerId), "detail", id] as const,
  auditLogs: (viewerId: string, id: string) =>
    [...accountsKeys.viewer(viewerId), "audit-logs", id] as const,
};

export function isAdminAccessError(error: unknown) {
  return (
    isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
  );
}

export async function listAccounts(query: AccountQuery, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/admin/users", {
    params: {
      limit: ACCOUNTS_PAGE_SIZE,
      offset: query.offset,
      search: query.searchValue,
      filter: query.filter,
      role: query.role !== "all" ? query.role : undefined,
      status: query.status !== "all" ? query.status : undefined,
    },
    signal,
  });
  return z
    .object({ success: z.literal(true), data: listSchema })
    .parse(response.data).data;
}

export async function adjustAccountCoins(
  userId: string,
  body: { delta: number; reason: string; idempotency_key: string },
) {
  const response = await apiClient.post<unknown>(
    `/admin/users/${z.uuid().parse(userId)}/wallet/adjust`,
    body,
  );
  return z
    .object({
      success: z.literal(true),
      data: z.object({
        user: accountSchema,
        transaction_id: z.uuid(),
        delta: z.number().int(),
        replayed: z.boolean(),
      }),
    })
    .parse(response.data).data;
}

export type UpdateAccountConfigBody = {
  question_bank_limit?: number | null;
  max_active_job_postings?: number | null;
  interview_slot_price_coins?: number | null;
  practice_price_coins?: number | null;
  daily_ai_actions_limit?: number | null;
  plan_tier?: string | null;
  feature_flags?: Record<string, boolean>;
  reason?: string;
};

const auditLogEntrySchema = z.object({
  id: z.uuid(),
  actor_admin_id: z.uuid(),
  actor_admin_name: z.string(),
  target_user_id: z.uuid(),
  action: z.string(),
  delta_amount: z.number().int().nullish(),
  before_state: z.record(z.string(), z.unknown()).nullish(),
  after_state: z.record(z.string(), z.unknown()).nullish(),
  reason: z.string(),
  transaction_id: z.uuid().nullish(),
  created_at: z.coerce.date(),
});
export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;

export async function listAccountAuditLogs(
  userId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `/admin/users/${z.uuid().parse(userId)}/audit-logs`,
    { signal },
  );
  return z
    .object({
      success: z.literal(true),
      data: z.object({ logs: z.array(auditLogEntrySchema) }),
    })
    .parse(response.data).data.logs;
}

export async function updateAccountConfig(
  userId: string,
  body: UpdateAccountConfigBody,
) {
  const response = await apiClient.patch<unknown>(
    `/admin/users/${z.uuid().parse(userId)}/config`,
    body,
  );
  return z
    .object({ success: z.literal(true), data: accountSchema })
    .parse(response.data).data;
}

export async function getAccount(id: string, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(
    `/admin/users/${z.uuid().parse(id)}`,
    { signal },
  );
  return z
    .object({ success: z.literal(true), data: accountSchema })
    .parse(response.data).data;
}

export type AccountAction =
  | { kind: "lock"; request: z.infer<typeof banRequestSchema> }
  | { kind: "unlock"; request: z.infer<typeof targetRequestSchema> };

export async function updateAccountLock(action: AccountAction) {
  const { userId } = targetRequestSchema.parse(action.request);
  let body: { reason?: string; expires_in?: number } = {};
  if (action.kind === "lock") {
    const request = banRequestSchema.parse(action.request);
    body = { reason: request.banReason, expires_in: request.banExpiresIn };
  }
  const response = await apiClient.post<unknown>(
    `/admin/users/${userId}/${action.kind}`,
    body,
  );
  return z
    .object({
      success: z.literal(true),
      data: z.object({
        user: accountSchema,
        changed: z.boolean(),
        notification: z.object({
          status: z.enum(["accepted", "failed", "not-needed"]),
        }),
      }),
    })
    .parse(response.data).data;
}

// A client error is shown by its stable API code in the active language; the server's own text
// never reaches the screen. `fallback` is the screen's translated copy for any other failure.
export function getAccountActionError(
  error: unknown,
  t: ErrorTranslator,
  fallback: string,
) {
  return isAxiosError(error) && error.response && error.response.status < 500
    ? apiErrorMessage(t, error, fallback)
    : fallback;
}

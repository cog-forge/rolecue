import { apiClient } from "@/lib/api/client";
import type {
  LimitRequest,
  AccountOverride,
  BankOption,
  BankPrefs,
  BulkOutcome,
  Entitlement,
  EntitlementDefinition,
  FacetOption,
  FieldDefinition,
  FieldDescriptor,
  FilterNode,
  Label,
  OptionKind,
  OptionSets,
  PatchBody,
  QuestionEvent,
  QuestionLink,
  QuestionVersion,
  SavedFilter,
  SearchRequest,
  SearchResult,
  SortSpec,
  WorkItem,
} from "./types";

const BASE = "/recruiter/question-bank";

type Envelope<T> = { data: T };

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await apiClient.get<Envelope<T>>(url, { signal });
  return res.data.data;
}
async function send<T>(
  method: "post" | "patch" | "put" | "delete",
  url: string,
  body?: unknown,
): Promise<T> {
  const res = await apiClient.request<Envelope<T>>({ method, url, data: body });
  return res.data?.data as T;
}

export const qbankKeys = {
  all: (userId: string) => ["qbank2", userId] as const,
  search: (userId: string, req: SearchRequest) =>
    [...qbankKeys.all(userId), "search", req] as const,
  fields: (userId: string) => [...qbankKeys.all(userId), "fields"] as const,
  options: (userId: string, key: string, filter: FilterNode, search: string) =>
    [...qbankKeys.all(userId), "options", key, filter, search] as const,
  detail: (userId: string, ref: string) =>
    [...qbankKeys.all(userId), "detail", ref] as const,
  events: (userId: string, id: string) =>
    [...qbankKeys.all(userId), "events", id] as const,
  versions: (userId: string, id: string) =>
    [...qbankKeys.all(userId), "versions", id] as const,
  performance: (userId: string, id: string) =>
    [...qbankKeys.all(userId), "performance", id] as const,
  links: (userId: string, id: string) =>
    [...qbankKeys.all(userId), "links", id] as const,
  labels: (userId: string) => [...qbankKeys.all(userId), "labels"] as const,
  customFields: (userId: string) =>
    [...qbankKeys.all(userId), "custom-fields"] as const,
  saved: (userId: string) =>
    [...qbankKeys.all(userId), "saved-filters"] as const,
  entitlements: (userId: string) =>
    [...qbankKeys.all(userId), "entitlements"] as const,
  optionSets: (userId: string) =>
    [...qbankKeys.all(userId), "option-sets"] as const,
  prefs: (userId: string) => [...qbankKeys.all(userId), "prefs"] as const,
};

export const searchQuestions = (req: SearchRequest, signal?: AbortSignal) =>
  apiClient
    .post<Envelope<SearchResult>>(`${BASE}/search`, req, { signal })
    .then((r) => r.data.data);

export const getFields = (signal?: AbortSignal) =>
  get<{ fields: FieldDescriptor[] }>(`${BASE}/fields`, signal).then(
    (d) => d.fields,
  );

export const setPinnedFields = (keys: string[]) =>
  send<void>("put", `${BASE}/pinned-fields`, { keys });

export function encodeFilter(filter: FilterNode): string {
  const json = JSON.stringify(filter);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const getFieldOptions = (
  key: string,
  filter: FilterNode,
  search: string,
  signal?: AbortSignal,
) => {
  const params = new URLSearchParams();
  params.set("filter", encodeFilter(filter));
  if (search) params.set("search", search);
  return get<{ options: FacetOption[] }>(
    `${BASE}/fields/${encodeURIComponent(key)}/options?${params}`,
    signal,
  ).then((d) => d.options);
};

export const getQuestion = (ref: string, signal?: AbortSignal) =>
  get<WorkItem>(`${BASE}/${encodeURIComponent(ref)}`, signal);

export const patchQuestion = (id: string, body: PatchBody) =>
  send<WorkItem>("patch", `${BASE}/${id}/work-item`, body);

export const getEvents = (id: string) =>
  get<{ events: QuestionEvent[] }>(`${BASE}/${id}/events`).then(
    (d) => d.events,
  );
export const getVersions = (id: string) =>
  get<{ versions: QuestionVersion[] }>(`${BASE}/${id}/versions`).then(
    (d) => d.versions,
  );
export const revertVersion = (
  id: string,
  version: number,
  expected_updated_at: string,
) =>
  send<WorkItem>("post", `${BASE}/${id}/versions/${version}/revert`, {
    expected_updated_at,
  });
export type Performance = {
  times_asked: number;
  postings: number;
  avg_score: number | null;
  skip_rate: number | null;
};
export const getPerformance = (id: string) =>
  get<Performance>(`${BASE}/${id}/performance`);
export const getLinks = (id: string) =>
  get<{ links: QuestionLink[] }>(`${BASE}/${id}/links`).then((d) => d.links);
export const addLink = (id: string, to: string, type: string) =>
  send<void>("post", `${BASE}/${id}/links`, { to, type });
export const removeLink = (id: string, linkId: string) =>
  send<void>("delete", `${BASE}/${id}/links/${linkId}`);
export const restoreAsVariant = (id: string, content: string) =>
  send<WorkItem>("post", `${BASE}/${id}/restore-variant`, { content });

export const bulkArchive = (
  items: { id: string; updated_at?: string }[],
  reason?: string,
  note?: string,
) =>
  send<{ items: BulkOutcome[] }>("post", `${BASE}/bulk/archive`, {
    items,
    reason,
    note,
  });
export const bulkRestore = (items: { id: string; updated_at?: string }[]) =>
  send<{ items: BulkOutcome[] }>("post", `${BASE}/bulk/restore`, { items });
export const bulkEdit = (body: {
  items: { id: string; updated_at?: string }[];
  add_labels?: string[];
  remove_labels?: string[];
  difficulty?: string | null;
  question_type?: string | null;
  status_key?: string | null;
  level_id?: string | null;
}) => send<{ items: BulkOutcome[] }>("post", `${BASE}/bulk/edit`, body);

export const listLabels = (includeArchived = false) =>
  get<{ labels: Label[] }>(
    `${BASE}/labels${includeArchived ? "?include_archived=true" : ""}`,
  ).then((d) => d.labels);
export const createLabel = (body: {
  name: string;
  color?: string;
  description?: string | null;
}) => send<Label>("post", `${BASE}/labels`, body);
export const updateLabel = (
  id: string,
  body: {
    name?: string;
    color?: string;
    description?: string | null;
    archived?: boolean;
  },
) => send<Label>("patch", `${BASE}/labels/${id}`, body);

export const deleteLabel = (id: string) =>
  send<{ questions_detached: number }>("delete", `${BASE}/labels/${id}`);

export const listCustomFields = (includeArchived = false) =>
  get<{ fields: FieldDefinition[] }>(
    `${BASE}/custom-fields${includeArchived ? "?include_archived=true" : ""}`,
  ).then((d) => d.fields);
export type FieldDefBody = {
  key?: string;
  name?: string;
  type?: string;
  options?: { id?: string; label: string; color?: string }[];
  required?: boolean;
  archived?: boolean;
  position?: number;
};
export const createCustomField = (body: FieldDefBody) =>
  send<FieldDefinition>("post", `${BASE}/custom-fields`, body);
export const deleteCustomField = (id: string) =>
  send<{ questions_cleared: number }>("delete", `${BASE}/custom-fields/${id}`);
export const updateCustomField = (id: string, body: FieldDefBody) =>
  send<FieldDefinition>("patch", `${BASE}/custom-fields/${id}`, body);

export const listSavedFilters = () =>
  get<{ filters: SavedFilter[] }>(`${BASE}/saved-filters`).then(
    (d) => d.filters,
  );
export const createSavedFilter = (body: {
  name: string;
  filter: FilterNode;
  sort?: SortSpec[];
  columns?: string[];
  is_starred?: boolean;
}) => send<SavedFilter>("post", `${BASE}/saved-filters`, body);
export const updateSavedFilter = (id: string, body: Partial<SavedFilter>) =>
  send<SavedFilter>("patch", `${BASE}/saved-filters/${id}`, body);
export const deleteSavedFilter = (id: string) =>
  send<void>("delete", `${BASE}/saved-filters/${id}`);

export const parseRql = (query: string) =>
  send<{ filter: FilterNode; sort: SortSpec[] | null }>(
    "post",
    `${BASE}/rql/parse`,
    { query },
  );
export const suggestRql = (q: string, pos: number, signal?: AbortSignal) =>
  get<{ suggestions: { text: string; kind: string; detail?: string }[] }>(
    `${BASE}/rql/suggest?q=${encodeURIComponent(q)}&pos=${pos}`,
    signal,
  ).then((d) => d.suggestions);

// ---- configurable value lists (status, difficulty, question type, seniority, archive reason) ----

export const getOptionSets = (signal?: AbortSignal) =>
  get<{ options: OptionSets }>(`${BASE}/options`, signal).then(
    (d) => d.options,
  );
export const createOption = (
  kind: OptionKind,
  body: { name: string; color?: string; description?: string | null },
) => send<BankOption>("post", `${BASE}/options/${kind}`, body);
export const updateOption = (
  kind: OptionKind,
  key: string,
  body: {
    name?: string;
    color?: string;
    description?: string | null;
    hidden?: boolean;
  },
) =>
  send<BankOption>(
    "patch",
    `${BASE}/options/${kind}/${encodeURIComponent(key)}`,
    body,
  );
export const resetOption = (kind: OptionKind, key: string) =>
  send<BankOption>(
    "post",
    `${BASE}/options/${kind}/${encodeURIComponent(key)}/reset`,
  );
export const reorderOptions = (kind: OptionKind, keys: string[]) =>
  send<{ options: BankOption[] }>("put", `${BASE}/options/${kind}/order`, {
    keys,
  }).then((d) => d.options);
export const deleteOption = (
  kind: OptionKind,
  key: string,
  replaceWith?: string | null,
) =>
  send<{ questions_updated: number }>(
    "delete",
    `${BASE}/options/${kind}/${encodeURIComponent(key)}${replaceWith ? `?replace_with=${encodeURIComponent(replaceWith)}` : ""}`,
  );

export const getPreferences = (signal?: AbortSignal) =>
  get<BankPrefs>(`${BASE}/preferences`, signal);
export const setPreferences = (body: BankPrefs) =>
  send<BankPrefs>("put", `${BASE}/preferences`, body);

export const getMyEntitlements = () =>
  get<{ entitlements: Entitlement[] }>(`${BASE}/entitlements`).then(
    (d) => d.entitlements,
  );

// ---- admin ----
export const adminGetDefinitions = () =>
  get<{ definitions: EntitlementDefinition[] }>(
    "/admin/entitlements/definitions",
  ).then((d) => d.definitions);
export const adminSetDefault = (key: string, value: number | boolean) =>
  send<void>(
    "put",
    `/admin/entitlements/definitions/${encodeURIComponent(key)}`,
    { value },
  );
export const adminGetPlans = () =>
  get<{ plans: Record<string, Record<string, number | boolean>> }>(
    "/admin/entitlements/plans",
  ).then((d) => d.plans);
export const adminSetPlan = (
  tier: string,
  key: string,
  value: number | boolean | null,
) =>
  send<void>(
    "put",
    `/admin/entitlements/plans/${tier}/${encodeURIComponent(key)}`,
    { value },
  );
export const adminGetAccount = (userId: string) =>
  get<{ effective: Entitlement[]; overrides: AccountOverride[] }>(
    `/admin/users/${userId}/entitlements`,
  );
export const adminSetOverride = (
  userId: string,
  key: string,
  body: { value: number | boolean; reason: string; expires_at?: string | null },
) =>
  send<void>(
    "put",
    `/admin/users/${userId}/entitlements/${encodeURIComponent(key)}`,
    body,
  );
export const adminClearOverride = (
  userId: string,
  key: string,
  reason: string,
) =>
  send<void>(
    "delete",
    `/admin/users/${userId}/entitlements/${encodeURIComponent(key)}?reason=${encodeURIComponent(reason)}`,
  );
export const adminListLabels = () =>
  get<{ labels: Label[] }>("/admin/question-bank/labels").then((d) => d.labels);
export const adminCreateLabel = (body: { name: string; color?: string }) =>
  send<Label>("post", "/admin/question-bank/labels", body);
export const adminUpdateLabel = (
  id: string,
  body: { name?: string; color?: string; archived?: boolean },
) => send<Label>("patch", `/admin/question-bank/labels/${id}`, body);
export const adminDeleteLabel = (id: string) =>
  send<{ questions_detached: number }>(
    "delete",
    `/admin/question-bank/labels/${id}`,
  );
export const adminListCustomFields = () =>
  get<{ fields: FieldDefinition[] }>("/admin/question-bank/custom-fields").then(
    (d) => d.fields,
  );
export const adminCreateCustomField = (body: FieldDefBody) =>
  send<FieldDefinition>("post", "/admin/question-bank/custom-fields", body);
export const adminDeleteCustomField = (id: string) =>
  send<{ questions_cleared: number }>(
    "delete",
    `/admin/question-bank/custom-fields/${id}`,
  );
export const adminUpdateCustomField = (id: string, body: FieldDefBody) =>
  send<FieldDefinition>(
    "patch",
    `/admin/question-bank/custom-fields/${id}`,
    body,
  );

// ---- limit requests ----
export const limitRequestKeys = {
  mine: (userId: string) =>
    [...qbankKeys.all(userId), "limit-requests"] as const,
  admin: (status: string, offset: number) =>
    ["admin-limit-requests", status, offset] as const,
};

export const requestLimit = (body: {
  key: string;
  value: number;
  reason: string;
}) => send<LimitRequest>("post", `${BASE}/limit-requests`, body);
export const myLimitRequests = () =>
  get<{ requests: LimitRequest[] }>(`${BASE}/limit-requests`).then(
    (d) => d.requests,
  );
export const cancelLimitRequest = (id: string) =>
  send<LimitRequest>("delete", `${BASE}/limit-requests/${id}`);

export const adminLimitRequests = (
  status: string,
  offset: number,
  limit = 20,
) =>
  get<{ requests: LimitRequest[]; total: number }>(
    `/admin/question-bank/limit-requests?${new URLSearchParams({
      status,
      offset: String(offset),
      limit: String(limit),
    })}`,
  );
export const adminDecideLimitRequest = (
  id: string,
  body: { approve: boolean; granted_value?: number; note?: string },
) =>
  send<LimitRequest>(
    "post",
    `/admin/question-bank/limit-requests/${id}/decision`,
    body,
  );

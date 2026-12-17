// Question Bank 2.0 contract (spec/SPEC-question-bank-v2.md §10). Mirrors api/internal/features/qbank2.

/** A system status (draft, ready, archived) or the key of a custom status the account added. */
export type QuestionStatus = string;

export type LabelRef = {
  id: string;
  name: string;
  slug: string;
  color: string;
};

export type Label = LabelRef & {
  description?: string | null;
  system: boolean;
  archived_at?: string | null;
  usage_count: number;
};

export type WorkItem = {
  id: string;
  key: string;
  number: number;
  status: QuestionStatus;
  /** The custom status chosen on purpose; null means the status is automatic. */
  status_key: string | null;
  source_type: string;
  content: string;
  expected_answer: string | null;
  labels: LabelRef[];
  topic_id: string | null;
  topic_name: string | null;
  topic_path: string | null;
  level_id: string | null;
  level_name: string | null;
  difficulty: string | null;
  question_type: string | null;
  rubric_id: string | null;
  rubric_name: string | null;
  rubric_needs_update: boolean;
  answer_missing: boolean;
  ready_for_import: boolean;
  needs_attention: boolean;
  answer_time_seconds: number | null;
  follow_up_probes: string[];
  red_flags: string[];
  private_notes: string | null;
  /** What a recruitment Candidate hears when they ask the interviewer to clarify this question (KAN-414). */
  clarification: string | null;
  custom_fields: Record<string, unknown>;
  import_count: number;
  last_imported_at: string | null;
  postings_using: number;
  archived_at: string | null;
  archive_reason: string | null;
  archive_note: string | null;
  created_at: string;
  updated_at: string;
};

export type FilterNode = {
  and?: FilterNode[];
  or?: FilterNode[];
  not?: FilterNode;
  field?: string;
  op?: string;
  values?: string[];
};

export type SortSpec = { field: string; dir: "asc" | "desc" };

export type SearchRequest = {
  filter: FilterNode;
  text?: string;
  sort?: SortSpec[];
  page?: { limit?: number; cursor?: string; offset?: number };
};

export type SearchResult = {
  items: WorkItem[];
  next_cursor: string | null;
  total: number;
  /** One count per status key (system and custom) plus "active" (everything not archived). */
  counts: Record<string, number>;
};

export type FieldOption = { id: string; label: string; color?: string };

export type FieldDescriptor = {
  key: string;
  name: string;
  type:
    | "enum"
    | "multi_ref"
    | "ref"
    | "date"
    | "number"
    | "text"
    | "boolean"
    | "select"
    | "multi_select"
    | "url";
  operators: string[];
  source: "builtin" | "custom";
  pinned: boolean;
  /** Left out of the filter UI by the account's choice; saved filters still use it. */
  hidden: boolean;
  sortable: boolean;
  options?: FieldOption[];
};

export type FacetOption = {
  id: string;
  label: string;
  color?: string;
  count: number;
  /** Level in a tree (topics): 1 is top level. */
  depth?: number;
};

export type FieldDefinition = {
  id: string;
  key: string;
  name: string;
  type:
    "text" | "number" | "select" | "multi_select" | "date" | "boolean" | "url";
  options: FieldOption[];
  required: boolean;
  system: boolean;
  archived_at?: string | null;
  position: number;
};

export type SavedFilter = {
  id: string;
  name: string;
  filter: FilterNode;
  sort: SortSpec[];
  columns: string[];
  is_starred: boolean;
  created_at: string;
  updated_at: string;
};

export type QuestionEvent = {
  id: number;
  type: string;
  field: string | null;
  old_value: unknown;
  new_value: unknown;
  created_at: string;
};

export type QuestionVersion = {
  version: number;
  content: string;
  expected_answer: string | null;
  rubric_id: string | null;
  created_at: string;
};

export type QuestionLink = {
  id: string;
  type: "variant_of" | "follow_up_of" | "duplicates" | "replaces";
  direction: "outgoing" | "incoming";
  other: { id: string; key: string; content: string; status: QuestionStatus };
  created_at: string;
};

export type BulkOutcome = {
  id: string;
  key?: string;
  outcome: string;
  updated_at?: string;
  message?: string;
  existing?: { id: string; content: string };
};

export type Entitlement = {
  key: string;
  value: number | boolean;
  source: "override" | "account_config" | "plan" | "system" | "fallback";
  description: string;
  usage?: number;
  expires_at?: string | null;
  /** Part of `value` bought with coins (the active-question limit only). */
  purchased?: number;
};

export type CapacityPurchase = {
  id: string;
  coins: number;
  questions: number;
  questions_per_coin: number;
  limit: number;
  purchased_total: number;
  replayed: boolean;
  starts_at?: string;
  expires_at?: string;
};

export type CapacityStatus = {
  questions_per_coin: number;
  period_days: number;
  grace_days: number;
  purge_days: number;
  blocks: {
    coins: number;
    questions: number;
    starts_at: string;
    expires_at: string;
  }[];
  warning: {
    expired_at: string;
    archives_at: string;
    questions: number;
  } | null;
  archived: number;
  purges_at: string | null;
};

export type EntitlementDefinition = {
  key: string;
  value_type: "int" | "bool";
  min_value: number | null;
  max_value: number | null;
  system_default: number | boolean;
  description: string;
};

export type AccountOverride = {
  key: string;
  value: number | boolean;
  reason: string;
  expires_at: string | null;
  set_at: string;
};

export type PatchBody = {
  expected_updated_at: string;
  content?: string;
  expected_answer?: string | null;
  rubric_id?: string | null;
  topic_id?: string | null;
  level_id?: string | null;
  difficulty?: string | null;
  question_type?: string | null;
  status_key?: string | null;
  label_ids?: string[];
  answer_time_seconds?: number | null;
  follow_up_probes?: string[];
  red_flags?: string[];
  private_notes?: string | null;
  clarification?: string | null;
  custom_fields?: Record<string, unknown>;
  is_active?: boolean;
  archive_reason?: string;
  archive_note?: string;
};

// ---- configurable value lists and preferences ----

export const OPTION_KINDS = [
  "status",
  "difficulty",
  "question_type",
  "seniority",
  "archive_reason",
] as const;
export type OptionKind = (typeof OPTION_KINDS)[number];

export type BankOption = {
  kind: OptionKind;
  key: string;
  name: string;
  default_name: string;
  color: string;
  default_color: string;
  description: string | null;
  position: number;
  system: boolean;
  hidden: boolean;
  customized: boolean;
  usage: number;
};

export type OptionSets = Record<OptionKind, BankOption[]>;

export const REQUIRABLE_FIELDS = [
  "difficulty",
  "question_type",
  "level",
  "topic",
  "labels",
] as const;
export type RequirableField = (typeof REQUIRABLE_FIELDS)[number];

export type BankPrefs = {
  defaults: {
    difficulty: string | null;
    question_type: string | null;
    level_id: string | null;
    topic_id: string | null;
    label_ids: string[];
    answer_time_seconds: number | null;
  };
  required: RequirableField[];
  view: {
    page_size: number;
    sort_field: string;
    sort_dir: "asc" | "desc";
    columns: string[];
  };
  filter_fields: { hidden: string[]; order: string[] };
};

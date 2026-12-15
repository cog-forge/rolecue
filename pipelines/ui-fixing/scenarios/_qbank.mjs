// Shared mock of the Question Bank API for scenarios. Shapes follow frontend/tests/unit/.../question-bank-v2.
const opt = (kind, key, name, color, position = 0, extra = {}) => ({
  kind, key, name, default_name: name, color, default_color: color, description: null, position,
  system: true, hidden: false, customized: false, usage: 0, ...extra,
});
export const optionSets = {
  status: [opt("status", "draft", "Draft", "#d97706"), opt("status", "ready", "Ready", "#16a34a", 10), opt("status", "archived", "Archived", "#6b7280", 20)],
  difficulty: [opt("difficulty", "easy", "Easy", "#16a34a"), opt("difficulty", "medium", "Medium", "#d97706", 10), opt("difficulty", "hard", "Hard", "#dc2626", 20)],
  question_type: [opt("question_type", "conceptual", "Conceptual", "#2563eb"), opt("question_type", "practical", "Practical", "#2563eb", 10)],
  seniority: [opt("seniority", "lvl-junior", "junior", "#16a34a"), opt("seniority", "lvl-senior", "senior", "#7c3aed", 10)],
  archive_reason: [opt("archive_reason", "outdated", "Outdated", "#6b7280")],
};
export const prefs = {
  defaults: { difficulty: null, question_type: null, level_id: null, topic_id: null, label_ids: [], answer_time_seconds: null },
  required: [],
  view: { page_size: 10, sort_field: "updated", sort_dir: "desc", columns: ["key", "status", "difficulty", "updated"] },
  filter_fields: { hidden: [], order: [] },
};
export const fields = [
  { key: "status", name: "Status", type: "enum", operators: ["in", "not_in"], source: "builtin", pinned: false, sortable: false, options: optionSets.status.map((o) => ({ id: o.key, label: o.name, color: o.color })) },
  { key: "difficulty", name: "Difficulty", type: "enum", operators: ["in", "not_in", "empty", "not_empty"], source: "builtin", pinned: false, sortable: false, options: optionSets.difficulty.map((o) => ({ id: o.key, label: o.name, color: o.color })) },
  { key: "labels", name: "Labels", type: "multi_ref", operators: ["in", "all", "not_in", "empty", "not_empty"], source: "builtin", pinned: false, sortable: false },
];
const TEXTS = [
  "How do you prevent stale closures and race conditions in asynchronous React data fetching, and how would you test it?",
  "In a Go backend, how would you structure concurrent request processing so that work can be cancelled when the client disconnects?",
  "Explain how React Server Components differ from Client Components in Next.js App Router and when each is the better choice.",
  "How do you design idempotent webhook handlers for third-party payment providers that retry deliveries out of order?",
  "What trade-offs come with optimistic concurrency control versus pessimistic row locking in a high-contention PostgreSQL workload?",
  "How do you diagnose and fix an N+1 query bottleneck in a REST API without breaking the existing response contract?",
  "When should you choose a composite B-tree index over several separate single-column indexes?",
  "How does PostgreSQL MVCC handle concurrent reads and writes without read locks, and what is the cost of vacuuming?",
];
export function item(n, over = {}) {
  const status = n % 7 === 0 ? "draft" : "ready";
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, key: `QB-${n}`, number: n, status, status_key: null,
    source_type: "manual", content: TEXTS[n % TEXTS.length], expected_answer: "x", labels: [], topic_id: null, topic_name: null,
    topic_path: null, level_id: null, level_name: null, difficulty: ["easy", "medium", "hard"][n % 3], question_type: "practical",
    rubric_id: null, rubric_name: null, rubric_needs_update: false, answer_missing: false, ready_for_import: true,
    needs_attention: false, answer_time_seconds: null, follow_up_probes: [], red_flags: [], private_notes: null,
    clarification: null, custom_fields: {}, import_count: 0, last_imported_at: null, postings_using: 0, archived_at: null,
    archive_reason: null, archive_note: null, created_at: "2026-12-01T10:00:00Z", updated_at: `2026-12-${String(15 - (n % 12)).padStart(2, "0")}T10:00:00Z`, ...over,
  };
}
export function qbankApi(url, method, _body, o = {}) {
  const p = url.pathname;
  if (!p.startsWith("/recruiter/question-bank")) return undefined;
  const sub = p.slice("/recruiter/question-bank".length);
  if (sub === "/search") {
    const total = o.total ?? 48;
    const page = o.items ?? Array.from({ length: Math.min(10, total) }, (_, i) => item(48 - i));
    return { items: page, next_cursor: null, total, counts: { active: total, draft: 2, ready: total - 4, archived: 2 } };
  }
  if (sub === "/fields") return { fields: o.fields ?? fields };
  if (sub === "/options") return { options: optionSets };
  if (sub === "/preferences") return prefs;
  if (sub === "/entitlements") return { entitlements: [] };
  if (sub === "/saved-filters") return { filters: [] };
  if (sub.startsWith("/fields/")) return { options: [] };
  if (sub === "/labels") return { labels: [] };
  if (sub === "/topics") return { topics: [] };
  return undefined;
}

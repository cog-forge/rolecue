// Admin Limits: remove Plan matrix so all users share unified global limits.
export default {
  name: "admin-unified-limits",
  path: "/admin/entitlements",
  viewport: { width: 1280, height: 1000 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/entitlements/definitions") {
      return {
        definitions: [
          { key: "qbank.max_active_questions", description: "Active questions in the recruiter's bank", value_type: "int", system_default: 50, min_value: 1, max_value: 50000 },
          { key: "qbank.max_custom_labels", description: "Custom labels in the recruiter's bank", value_type: "int", system_default: 30, min_value: 1, max_value: 500 },
          { key: "qbank.max_labels_per_question", description: "Labels attached to one question", value_type: "int", system_default: 8, min_value: 1, max_value: 50 },
          { key: "qbank.max_saved_filters", description: "Saved filter views per recruiter", value_type: "int", system_default: 20, min_value: 1, max_value: 200 },
          { key: "qbank.max_bulk_action_size", description: "Questions changed in one bulk action", value_type: "int", system_default: 200, min_value: 1, max_value: 5000 },
          { key: "qbank.max_tags_per_question", description: "Tags attached to one question", value_type: "int", system_default: 10, min_value: 1, max_value: 50 },
          { key: "qbank.max_filter_clauses", description: "Filter clauses in one search query", value_type: "int", system_default: 10, min_value: 1, max_value: 50 },
        ],
      };
    }
    if (u.pathname === "/admin/entitlements/plans") {
      return {
        plans: {
          starter: { "qbank.max_active_questions": 100 },
          growth: { "qbank.max_active_questions": 500 },
          enterprise: { "qbank.max_active_questions": 5000 },
        },
      };
    }
  },
  selector: "main",
};

const def = (key, description, def, min, max, type = "int") => ({ key, value_type: type, system_default: def, min_value: min, max_value: max, description });
const defs = [
  def("qbank.archive_retention_days", "Days archived questions are kept (0 = forever)", 0, 0, 3650),
  def("qbank.max_active_questions", "Active questions a recruiter can keep in the Question Bank", 100, 1, 50000),
  def("qbank.max_bulk_items", "Questions in one bulk save or bulk action", 50, 1, 500),
  def("qbank.max_custom_fields", "Custom fields a recruiter can define", 5, 0, 100),
  def("qbank.max_custom_labels", "Labels a recruiter can create", 20, 0, 5000),
  def("qbank.max_saved_filters", "Saved filters a recruiter can keep", 5, 0, 500),
];
const plans = {
  starter: { "qbank.max_bulk_items": 50, "qbank.max_custom_fields": 5, "qbank.max_custom_labels": 23 },
  growth: { "qbank.max_bulk_items": 50, "qbank.max_custom_fields": 15, "qbank.max_custom_labels": 300 },
  enterprise: { "qbank.max_bulk_items": 100, "qbank.max_custom_fields": 50, "qbank.max_custom_labels": 2000, "qbank.max_saved_filters": 200 },
};
export default {
  name: "admin-entitlements",
  path: "/admin/entitlements",
  viewport: { width: 1280, height: 1100 },
  user: { role: "admin", full_name: "Admin" },
  api(u) {
    if (u.pathname === "/admin/entitlements/definitions") return { definitions: defs };
    if (u.pathname === "/admin/entitlements/plans") return { plans };
  },
  selector: "main",
};

// Shared mocks of the fixes reported on 2026-12-16 (#ui-fixing and #bug).
export const id = (n, group = "a") => `${group.repeat(8)}-${group.repeat(4)}-4${group.repeat(3)}-8${group.repeat(3)}-${String(n).padStart(12, "0")}`;
export const candidate = { full_name: "Trần Minh Khang", email: "khang@example.com", role: "candidate" };
export const paged = (items, total = items.length) => ({ items, total, page: 1, page_size: 20 });
export const listed = (items) => ({ items, pagination: { limit: 100, offset: 0, total: items.length } });
export const wallet = { id: id(1, "e"), user_id: id(1), balance: 1040 };

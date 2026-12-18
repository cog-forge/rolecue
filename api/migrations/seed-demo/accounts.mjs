import { id } from "./core.mjs";

export const names = [
  ["bao", "Nguyễn Quốc Bảo"],
  ["nam", "Đặng Hoài Nam"],
  ["khang", "Trần Minh Khang"],
  ["anh", "Phạm Khánh Anh"],
  ["trong", "Lê Đức Trọng"],
];
export const roles = ["admin", "recruiter", "candidate"];
export const users = Object.fromEntries(
  roles.map((role) => [
    role,
    names.map(([handle, name]) => ({
      id: id("user", role, handle),
      name,
      email: `${handle}.${role}@gmail.com`,
      role,
    })),
  ]),
);
// Accounts for states that need a user of their own. They join `identities` only: `names`, `users` and
// `workspaces` keep the five-name layout that avatar, listing and media fixtures are indexed by.
//   linh: locked accounts; minh: unfinished onboarding; hoa: plan tier and quota overrides.
export const edgeNames = [
  ["linh", "Võ Thùy Linh"],
  ["minh", "Hoàng Nhật Minh"],
  ["hoa", "Bùi Thanh Hoa"],
];
// Applicants and small employers, so lists have pages: a long applicant list, a fuller job board, and an
// Admin account list past the first page.
export const poolNames = [
  ["an", "Trịnh Bảo An"],
  ["binh", "Đỗ Thanh Bình"],
  ["chau", "Lý Minh Châu"],
  ["dung", "Ngô Tiến Dũng"],
  ["giang", "Phan Hương Giang"],
  ["hai", "Vũ Đức Hải"],
  ["hieu", "Mai Trung Hiếu"],
  ["huong", "Đinh Thu Hương"],
  ["lan", "Tạ Ngọc Lan"],
  ["long", "Hồ Hoàng Long"],
  ["mai", "Cao Tuyết Mai"],
  ["phuc", "Lâm Gia Phúc"],
  ["quan", "Kiều Anh Quân"],
  ["son", "Dương Thái Sơn"],
  ["thao", "Huỳnh Phương Thảo"],
  ["vy", "Châu Tường Vy"],
];
const byRole = (list) =>
  Object.fromEntries(
    roles.map((role) => [
      role,
      list.map(([handle, name]) => ({
        id: id("user", role, handle),
        name,
        email: `${handle}.${role}@gmail.com`,
        role,
      })),
    ]),
  );
export const edgeUsers = byRole(edgeNames);
export const poolUsers = byRole(poolNames);
export const edge = Object.fromEntries(
  edgeNames.map(([handle], index) => [
    handle,
    Object.fromEntries(roles.map((role) => [role, edgeUsers[role][index]])),
  ]),
);
export const identities = [
  ...Object.values(users).flat(),
  ...Object.values(edgeUsers).flat(),
  ...Object.values(poolUsers).flat(),
];

export const companies = [
  "Lotus Systems",
  "Mekong Labs",
  "Saigon Product Studio",
  "Lantern Digital",
  "Delta Cloud",
];
export const workspaces = [...users.candidate, ...users.recruiter];
export const poolCompanies = [
  "Hue Software Works",
  "Cantho Data",
  "Halong Robotics",
  "Nhatrang Travel Tech",
  "Vungtau Energy Systems",
  "Dalat Agritech",
  "Quynhon AI Lab",
  "Haiphong Logistics",
  "Vinh Edu Platform",
  "Buonmathuot Coffee Tech",
  "Phanthiet Retail",
  "Bienhoa Manufacturing",
  "Thudau Health",
  "Longxuyen Fintech",
  "Camau Marine Data",
  "Laocai Cloud",
];

// The users row of an account: onboarding and lock states for the edge accounts, company details for
// recruiters, and a sign-up date before any of the account's activity (which reaches back about 90 days).
export function userRow(user, index, now) {
  const created = new Date(now.getTime() - (130 - index / 2) * 86_400_000);
  const row = {
    ...user,
    email_verified: true,
    onboarding_status: "completed",
    company_name: null,
    company_website: null,
    is_locked: false,
    lock_reason: null,
    lock_expires_at: null,
    created_at: created,
    updated_at: created,
  };
  const core = users.recruiter.indexOf(user);
  const pooled = poolUsers.recruiter.indexOf(user);
  if (core >= 0) row.company_name = companies[index % names.length];
  if (pooled >= 0) row.company_name = poolCompanies[pooled];
  if (user === edge.hoa.recruiter) row.company_name = "Hanoi Fintech Hub";
  if (user === edge.linh.recruiter) row.company_name = "Quick Hire Agency";
  if (row.company_name) row.company_website = "https://example.com";
  if (user === edge.minh.candidate) row.onboarding_status = "pending";
  if (user === edge.minh.recruiter) row.onboarding_status = "role_selected";
  if (user === edge.linh.candidate) {
    row.is_locked = true;
    row.lock_reason = "Shared interview questions publicly during an active interview window.";
    row.lock_expires_at = new Date(now.getTime() + 7 * 86_400_000);
  }
  if (user === edge.linh.recruiter) {
    row.is_locked = true;
    row.lock_reason = "Job postings did not describe a real open role.";
  }
  if (row.is_locked) row.updated_at = new Date(now.getTime() - 2 * 86_400_000);
  return row;
}

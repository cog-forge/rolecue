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
export const identities = Object.values(users).flat();

export const companies = [
  "Lotus Systems",
  "Mekong Labs",
  "Saigon Product Studio",
  "Lantern Digital",
  "Delta Cloud",
];
export const workspaces = [...users.candidate, ...users.recruiter];

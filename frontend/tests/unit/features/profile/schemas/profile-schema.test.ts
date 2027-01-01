import { describe, expect, it } from "vitest";
import {
  createProfileFormSchema,
  profilePatch,
  profileValues,
  type Profile,
} from "@/features/profile/schemas/profile-schema";
const profile: Profile = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Nam",
  email: "nam@example.com",
  image: null,
  role: "candidate",
  email_verified: true,
  company_name: null,
  company_website: null,
  created_at: "2026-10-07T16:00:00Z",
  updated_at: "2026-10-07T16:00:00Z",
};
describe("profile contract", () => {
  it("validates Unicode name length", () => {
    const schema = createProfileFormSchema(profile);
    expect(
      schema.safeParse({
        ...profileValues(profile),
        full_name: "ệ".repeat(100),
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        ...profileValues(profile),
        full_name: "ệ".repeat(101),
      }).success,
    ).toBe(false);
  });
  it("sends only changed fields editable by a candidate", () => {
    const p = { ...profile, image: "https://example.com/a.png" };
    expect(
      profilePatch(
        {
          ...profileValues(p),
          full_name: "  New name  ",
          company_name: "forbidden",
        },
        p,
      ),
    ).toEqual({ full_name: "New name" });
  });
  it("allows saving a name without rejecting an unchanged legacy image", () => {
    const p = { ...profile, image: "http://legacy.example.com/a.png" };
    expect(
      createProfileFormSchema(p).safeParse({
        ...profileValues(p),
        full_name: "New name",
      }).success,
    ).toBe(true);
    expect(
      profilePatch({ ...profileValues(p), full_name: "New name" }, p),
    ).toEqual({ full_name: "New name" });
  });
  it("says what a company name needs, and leaves a stored one alone", () => {
    const stored = {
      ...profile,
      role: "recruiter" as const,
      company_name: "123",
      company_website: "https://acme.example",
    };
    const check = (company_name: string) =>
      createProfileFormSchema(stored).safeParse({
        ...profileValues(stored),
        company_name,
      });
    for (const value of ["123456", "!!!", "x"])
      expect(check(value).error?.issues[0]).toMatchObject({
        path: ["company_name"],
        message: "A company name needs at least 2 characters, with a letter.",
      });
    expect(check("123").success).toBe(true);
    expect(check("3M").success).toBe(true);
  });
  it("normalizes recruiter blanks to null and does not overwrite omitted fields", () => {
    const p = {
      ...profile,
      role: "recruiter" as const,
      company_name: "Acme",
      company_website: "https://acme.example",
    };
    expect(
      profilePatch({ ...profileValues(p), company_name: "  " }, p),
    ).toEqual({ company_name: null });
    expect(profilePatch(profileValues(p), p)).toEqual({});
  });
});

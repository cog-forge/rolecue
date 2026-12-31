import { describe, expect, it } from "vitest";
import { enforcePasswordPolicy } from "../../src/password-policy";

describe("enforcePasswordPolicy", () => {
  it.each(["/sign-up/email", "/change-password", "/reset-password"])(
    "refuses a password of only spaces on %s",
    (path) => {
      const body = { password: "        ", newPassword: "        " };
      expect(() => enforcePasswordPolicy({ path, body })).toThrow(
        "Use at least one letter and one number.",
      );
    },
  );

  it("accepts letters and numbers, and leaves sign-in alone", () => {
    expect(() =>
      enforcePasswordPolicy({
        path: "/sign-up/email",
        body: { password: "mật khẩu 2026" },
      }),
    ).not.toThrow();
    expect(() =>
      enforcePasswordPolicy({
        path: "/sign-in/email",
        body: { password: "1" },
      }),
    ).not.toThrow();
  });
});

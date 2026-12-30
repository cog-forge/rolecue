import { APIError } from "better-auth/api";

const newPasswordField: Record<string, string> = {
  "/sign-up/email": "password",
  "/change-password": "newPassword",
  "/reset-password": "newPassword",
};

// Length alone lets eight spaces through, so a new password needs a letter and a number.
// Plain function so auth.ts can run it inside its single hooks.before middleware.
export const enforcePasswordPolicy = (ctx: {
  path: string;
  body?: unknown;
}) => {
  const field = newPasswordField[ctx.path];
  if (!field) return;
  const value = (ctx.body as Record<string, unknown> | null | undefined)?.[
    field
  ];
  if (typeof value !== "string") return;
  if (!/\p{L}/u.test(value) || !/\p{N}/u.test(value))
    throw new APIError("BAD_REQUEST", {
      code: "PASSWORD_TOO_WEAK",
      message: "Use at least one letter and one number.",
    });
};

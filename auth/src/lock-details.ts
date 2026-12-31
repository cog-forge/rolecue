import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

// A locked account is told why, until when and whom to write to. The ban check runs after the password was
// verified, so none of this is shown to someone who only knows the email address.
export const lockDetails = (supportEmail: string | undefined) =>
  ({
    id: "lock-details",
    hooks: {
      after: [
        {
          matcher: (context) => context.path === "/sign-in/email",
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            if (
              !(returned instanceof APIError) ||
              returned.body?.code !== "BANNED_USER"
            )
              return;
            const email: unknown = ctx.body?.email;
            if (typeof email !== "string") return;
            const found =
              await ctx.context.internalAdapter.findUserByEmail(email);
            const user = found?.user as
              | { banReason?: string | null; banExpires?: Date | null }
              | undefined;
            throw new APIError("FORBIDDEN", {
              ...returned.body,
              lockReason: user?.banReason ?? undefined,
              lockExpiresAt: user?.banExpires?.toISOString(),
              supportEmail,
            });
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;

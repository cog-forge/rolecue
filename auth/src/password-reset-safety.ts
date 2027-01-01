import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

const resetPrefix = "reset-password:";

type ResetLinkStore = {
  deleteMany: (data: {
    model: string;
    where: {
      field: string;
      value: string;
      operator?: "eq" | "starts_with";
    }[];
  }) => Promise<number>;
};

// Better Auth only consumes the link that was used. Once the password changed, every other link already sent
// to the mailbox must stop working too.
export const discardResetLinks = (store: ResetLinkStore, userId: string) =>
  store.deleteMany({
    model: "verification",
    where: [
      { field: "value", value: userId },
      { field: "identifier", operator: "starts_with", value: resetPrefix },
    ],
  });

const reused = () =>
  new APIError("BAD_REQUEST", {
    code: "PASSWORD_UNCHANGED",
    message: "The new password must differ from the current one.",
  });

const text = (value: unknown) =>
  typeof value === "string" ? value : undefined;

export const passwordResetSafety = () =>
  ({
    id: "rolecue-password-reset-safety",
    hooks: {
      before: [
        {
          matcher: (context) => context.path === "/reset-password",
          handler: createAuthMiddleware(async (ctx) => {
            const token = text(ctx.body?.token) ?? text(ctx.query?.token);
            const password = text(ctx.body?.newPassword);
            if (!token || !password) return;
            const { internalAdapter, password: hasher } = ctx.context;
            const link = await internalAdapter.findVerificationValue(
              `${resetPrefix}${token}`,
            );
            // An unknown or expired link is answered by the endpoint itself.
            if (!link || link.expiresAt < new Date()) return;
            const account = await internalAdapter.findCredentialAccount(
              link.value,
            );
            if (
              account?.password &&
              (await hasher.verify({ hash: account.password, password }))
            )
              throw reused();
          }),
        },
        {
          matcher: (context) => context.path === "/change-password",
          handler: createAuthMiddleware(async (ctx) => {
            const next = text(ctx.body?.newPassword);
            if (next && next === text(ctx.body?.currentPassword))
              throw reused();
          }),
        },
      ],
      after: [
        {
          matcher: (context) => context.path === "/change-password",
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as
              { user?: { id?: unknown } } | undefined;
            if (returned instanceof APIError) return;
            const userId = text(returned?.user?.id);
            if (userId) await discardResetLinks(ctx.context.adapter, userId);
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;

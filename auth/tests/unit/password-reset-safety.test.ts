// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { authOptions } from "../../src/options";
import {
  discardResetLinks,
  passwordResetSafety,
} from "../../src/password-reset-safety";
import { syntheticUser } from "../../src/synthetic-user";

const base = "http://localhost:3000/api/auth";
const email = "candidate@example.com";
const password = "RoleCue-Test-Password-1";
const nextPassword = "RoleCue-Next-Password-2";

let links: string[];
let auth: ReturnType<typeof createTestAuth>;

function createTestAuth() {
  const instance = betterAuth({
    ...authOptions,
    plugins: [...authOptions.plugins, passwordResetSafety()],
    baseURL: "http://localhost:3000",
    secret: "test-secret-at-least-thirty-two-characters",
    database: memoryAdapter({
      users: [],
      sessions: [],
      accounts: [],
      verifications: [],
      two_factors: [],
      rate_limits: [],
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      customSyntheticUser: syntheticUser,
      sendResetPassword: async ({ token }) => {
        links.push(token);
      },
      onPasswordReset: async ({ user }) => {
        await discardResetLinks(await adapter(), user.id);
      },
    },
    rateLimit: { enabled: false },
    logger: { level: "error" },
  });
  const adapter = async (): Promise<Parameters<typeof discardResetLinks>[0]> =>
    (await instance.$context).adapter;
  return instance;
}

const post = (path: string, body: unknown, cookie?: string) =>
  auth.handler(
    new Request(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "http://localhost:3000",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const signUp = async (address: string) =>
  (
    (await (
      await post("/sign-up/email", { email: address, name: "x", password })
    ).json()) as { user: Record<string, unknown> }
  ).user;

const requestLink = async (address = email) => {
  await post("/request-password-reset", { email: address });
  return links.at(-1)!;
};
const reset = (token: string, newPassword: string) =>
  post("/reset-password", { token, newPassword });
const codeOf = async (response: Response) =>
  ((await response.json()) as { code?: string }).code;

beforeEach(async () => {
  links = [];
  auth = createTestAuth();
  const user = await signUp(email);
  const { internalAdapter } = await auth.$context;
  await internalAdapter.updateUser(user.id as string, { emailVerified: true });
});

describe("password reset safety", () => {
  it("kills an older link once another link changed the password", async () => {
    const older = await requestLink();
    const newer = await requestLink();
    expect((await reset(newer, nextPassword)).status).toBe(200);

    const replay = await reset(older, "Another-Password-3");
    expect(replay.status).toBe(400);
    expect(await codeOf(replay)).toBe("INVALID_TOKEN");
  });

  it("kills a pending link when the password is changed while signed in", async () => {
    const pending = await requestLink();
    const signIn = await post("/sign-in/email", { email, password });
    const cookie = signIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const change = await post(
      "/change-password",
      { currentPassword: password, newPassword: nextPassword },
      cookie,
    );
    expect(change.status).toBe(200);
    expect((await reset(pending, "Another-Password-3")).status).toBe(400);
  });

  it("keeps another account's link and a link after a failed change", async () => {
    const other = await signUp("other@example.com");
    const { internalAdapter } = await auth.$context;
    await internalAdapter.updateUser(other.id as string, {
      emailVerified: true,
    });
    const otherLink = await requestLink("other@example.com");
    expect((await reset(await requestLink(), nextPassword)).status).toBe(200);
    expect((await reset(otherLink, nextPassword)).status).toBe(200);
  });

  it("refuses the current password and leaves the link usable", async () => {
    const link = await requestLink();
    const same = await reset(link, password);
    expect(same.status).toBe(400);
    expect(await codeOf(same)).toBe("PASSWORD_UNCHANGED");
    expect((await reset(link, nextPassword)).status).toBe(200);
  });
});

describe("sign-up for an address that already has an account", () => {
  it("answers with the same fields and values as a new address", async () => {
    const existing = await signUp(email);
    const fresh = await signUp("new@example.com");
    const perAccount = ["id", "email", "createdAt", "updatedAt"];
    // The in-memory store leaves out empty fields, Postgres returns them as null. Every field either answer
    // has is compared, so a plugin that adds one has to be followed by the stand-in.
    for (const key of new Set([
      ...Object.keys(existing),
      ...Object.keys(fresh),
    ]))
      if (!perAccount.includes(key))
        expect([key, existing[key] ?? null]).toEqual([key, fresh[key] ?? null]);
    expect(existing.role).toBe("candidate");
  });
});

// @vitest-environment node
import { describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { authOptions } from "../../src/options";
import { rateLimitIpAddress, rateLimitOptions } from "../../src/rate-limit";

const base = "http://localhost:3000/api/auth";
const password = "RoleCue-Test-Password";

// Uses the exported production config unchanged; only the database is in memory.
function createTestAuth(trustedProxies: readonly string[] = []) {
  return betterAuth({
    ...authOptions,
    advanced: {
      ...authOptions.advanced,
      ipAddress: rateLimitIpAddress(trustedProxies),
    },
    rateLimit: rateLimitOptions,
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
    emailAndPassword: { enabled: true },
    logger: { level: "error" },
  });
}

async function signIn(
  auth: ReturnType<typeof createTestAuth>,
  ip: string,
  body: Record<string, string>,
) {
  return auth.handler(
    new Request(base + "/sign-in/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": ip,
      },
      body: JSON.stringify(body),
    }),
  );
}

describe("auth rate limiting", () => {
  it("returns 429 after the configured sign-in maximum per client IP", async () => {
    const auth = createTestAuth();
    const { max } = rateLimitOptions.customRules["/sign-in/email"] as {
      max: number;
    };
    const attempt = { email: "nobody@example.com", password };

    for (let i = 0; i < max; i++) {
      const response = await signIn(auth, "203.0.113.10", attempt);
      expect(response.status).toBe(401);
    }

    const limited = await signIn(auth, "203.0.113.10", attempt);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("X-Retry-After"))).toBeGreaterThan(0);

    // Another client IP has its own bucket and is still allowed through.
    const otherIp = await signIn(auth, "203.0.113.11", attempt);
    expect(otherIp.status).toBe(401);
  });
});

// What Cloudflare (edge 173.245.48.7) and the ALB (appends the address it was called from) produce:
// "<client>, <edge>". A visitor may also send their own X-Forwarded-For, which ends up on the left.
const productionProxies = ["10.20.0.0/16", "173.245.48.0/20"];
const edge = "173.245.48.7";
const attempt = { email: "nobody@example.com", password };

describe("sign-in rate limit behind Cloudflare and the load balancer", () => {
  it("without trusted proxies, a two-entry chain shares one bucket (the defect this guards)", async () => {
    const auth = createTestAuth();
    for (let i = 0; i < 5; i++) {
      const r = await signIn(auth, `203.0.113.${i + 1}, ${edge}`, attempt);
      expect(r.status).toBe(401);
    }
    const other = await signIn(auth, `203.0.113.99, ${edge}`, attempt);
    expect(other.status).toBe(429);
  });

  it("with trusted proxies, each visitor has their own bucket", async () => {
    const auth = createTestAuth(productionProxies);
    for (let i = 0; i < 5; i++) {
      const r = await signIn(auth, `203.0.113.10, ${edge}`, attempt);
      expect(r.status).toBe(401);
    }
    const sameClient = await signIn(auth, `203.0.113.10, ${edge}`, attempt);
    expect(sameClient.status).toBe(429);
    const otherClient = await signIn(auth, `203.0.113.11, ${edge}`, attempt);
    expect(otherClient.status).toBe(401);
  });

  it("ignores entries a visitor prepends, so a spoofed header cannot dodge the limit", async () => {
    const auth = createTestAuth(productionProxies);
    for (let i = 0; i < 5; i++) {
      const r = await signIn(
        auth,
        `198.51.100.${i + 1}, 203.0.113.20, ${edge}`,
        attempt,
      );
      expect(r.status).toBe(401);
    }
    const limited = await signIn(
      auth,
      `198.51.100.200, 203.0.113.20, ${edge}`,
      attempt,
    );
    expect(limited.status).toBe(429);
  });

  it("does not let a visitor choose a bucket by sending a trusted-looking address on the left", async () => {
    const auth = createTestAuth(productionProxies);
    for (let i = 0; i < 5; i++) {
      const r = await signIn(auth, `10.20.1.5, 203.0.113.30, ${edge}`, attempt);
      expect(r.status).toBe(401);
    }
    const limited = await signIn(auth, `203.0.113.30, ${edge}`, attempt);
    expect(limited.status).toBe(429);
  });
});

describe("internal session verification", () => {
  it("never rate limits get-session calls that carry no client IP", async () => {
    const auth = createTestAuth();
    for (let i = 0; i < 150; i++) {
      const response = await auth.handler(
        new Request(base + "/get-session?disableCookieCache=true", {
          headers: { Accept: "application/json" },
        }),
      );
      expect(response.status).toBe(200);
    }
  });
});

import type { BetterAuthOptions } from "better-auth";

// Explicit limits, not NODE_ENV-dependent: Better Auth enables rate limiting only in production by
// default and keeps counters in process memory. Counters live in PostgreSQL so every replica and
// restart shares them. Windows are seconds; max is requests per window, per client IP and path.
export const rateLimitOptions = {
  enabled: true,
  storage: "database",
  modelName: "rate_limits",
  fields: { key: "key", count: "count", lastRequest: "last_request" },
  customRules: {
    // Go calls this server-to-server for every authenticated API request without a client IP, so a
    // limit would put all users in one shared bucket and turn into 503s. Session lookups stay
    // unlimited here; the abuse targets are the credential endpoints below.
    "/get-session": false,
    // Password guessing: a real user needs at most a few tries per minute.
    "/sign-in/email": { window: 60, max: 5 },
    // Each call sends mail, so keep it well below what a mailbox flood needs.
    "/request-password-reset": { window: 60, max: 3 },
    "/send-verification-email": { window: 60, max: 3 },
    // Six-digit TOTP codes and backup codes are brute-forceable without a per-IP cap.
    "/two-factor/verify-totp": { window: 60, max: 5 },
    "/two-factor/verify-backup-code": { window: 60, max: 5 },
  },
} satisfies NonNullable<BetterAuthOptions["rateLimit"]>;

// The client IP decides the rate-limit key. Every proxy in front of auth appends the address it
// received the request from to X-Forwarded-For, so a client-supplied value arrives as an extra
// entry on the left. Better Auth resolves the IP from the header in one of two ways:
// - no trusted proxies: only a single-valued header is believed. A longer chain (Cloudflare and the
//   ALB add two entries) yields no IP, so every visitor falls into one shared "no-trusted-ip" bucket;
// - trusted proxies listed: entries are dropped from the right while they belong to a trusted proxy,
//   and the first remaining one is the client. Spoofed entries sit to the left of it and are ignored.
// Production lists the VPC and Cloudflare ranges in AUTH_TRUSTED_PROXIES. With no list the safe
// single-valued behaviour stays. Pinning the header name keeps the key independent of library defaults.
export function rateLimitIpAddress(trustedProxies: readonly string[] = []) {
  return {
    ipAddressHeaders: ["x-forwarded-for"],
    trustedProxies: [...trustedProxies],
  } satisfies NonNullable<BetterAuthOptions["advanced"]>["ipAddress"];
}

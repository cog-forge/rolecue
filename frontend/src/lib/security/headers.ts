// Security headers for the Next.js app. Pure functions so next.config.ts, the CSP proxy and the
// unit tests share one definition. Keep the header snippet in .caddy/Caddyfile.deploy in sync.

const DENIED_FEATURES =
  "geolocation=(), payment=(), usb=(), bluetooth=(), serial=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), interest-cohort=()";

function origin(value: string | undefined | null) {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

// The interview room records audio. The Avaturn creator iframe needs the camera, and an iframe's
// allow="camera *" cannot widen the parent's policy, so the configured Avaturn origin is named here.
export function buildPermissionsPolicy(avaturnProjectUrl?: string | null) {
  const avaturn = origin(avaturnProjectUrl);
  const camera = avaturn ? `camera=(self "${avaturn}")` : "camera=(self)";
  return `${camera}, microphone=(self), ${DENIED_FEATURES}`;
}

export function buildStaticSecurityHeaders(avaturnProjectUrl?: string | null) {
  return [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: buildPermissionsPolicy(avaturnProjectUrl),
    },
  ];
}

// `async` is required by the shape of Next's headers().
export async function buildNextHeaders() {
  return [
    {
      source: "/:path*",
      headers: buildStaticSecurityHeaders(
        process.env.NEXT_PUBLIC_AVATURN_PROJECT_URL,
      ),
    },
  ];
}

export type CspOptions = {
  nonce: string;
  isDev: boolean;
  apiBaseUrl?: string;
  avaturnProjectUrl?: string | null;
  // Origin of the object storage that presigned upload/download URLs point at. The browser talks to it
  // directly (fetch/axios PUT and GET), so it needs connect-src, and the CV and JD previews frame it, so it
  // needs frame-src; empty or invalid adds nothing.
  storageOrigin?: string | null;
};

function unique(values: Array<string | null>) {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
}

export function buildCsp({
  nonce,
  isDev,
  apiBaseUrl,
  avaturnProjectUrl,
  storageOrigin,
}: CspOptions) {
  const api = origin(apiBaseUrl);
  const avaturn = origin(avaturnProjectUrl);
  const storage = origin(storageOrigin);
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      unique([
        "'self'",
        `'nonce-${nonce}'`,
        "'strict-dynamic'",
        isDev ? "'unsafe-eval'" : null,
      ]),
    ],
    // Inline style attributes (framer-motion, three, Radix) cannot carry a nonce.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", unique(["'self'", "blob:", "data:", api, storage])],
    ["media-src", unique(["'self'", "blob:", "data:", api, storage])],
    ["font-src", ["'self'", "data:"]],
    [
      "connect-src",
      unique([
        "'self'",
        api,
        // The interview room uses a WebSocket on the API origin.
        api ? api.replace(/^http/, "ws") : null,
        avaturn,
        storage,
        // Avaturn exports are fetched over https (validated in avaturn-export.ts).
        "https://*.avaturn.dev",
        "https://*.avaturn.live",
        "blob:",
        "data:",
        isDev ? "ws:" : null,
      ]),
    ],
    ["worker-src", ["'self'", "blob:"]],
    // The original PDF of a Role Profile opens in a frame, straight from its presigned URL.
    [
      "frame-src",
      unique(["'self'", avaturn, "https://*.avaturn.dev", storage]),
    ],
    ["frame-ancestors", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    // PayOS checkout is a top-level redirect, which form-action does not restrict.
    ["form-action", ["'self'"]],
  ];
  return directives
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

// Only CSP_ENFORCE=true enforces the policy; anything else keeps it report-only.
export function cspHeaderName(enforce: string | undefined) {
  return enforce === "true"
    ? "Content-Security-Policy"
    : "Content-Security-Policy-Report-Only";
}

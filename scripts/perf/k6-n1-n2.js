import exec from "k6/execution";
import http from "k6/http";
import { sleep } from "k6";
import { SharedArray } from "k6/data";
import { Counter, Rate } from "k6/metrics";

const DEFAULT_BASE_URL = "http://localhost:3810";
const baseUrl = (__ENV.BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, "");
const apiBaseUrl = (
  __ENV.API_BASE_URL ||
  (baseUrl === DEFAULT_BASE_URL ? "http://localhost:8710" : "")
).replace(/\/$/, "");
const accountsFile = __ENV.ACCOUNTS_FILE || "./.nfr-accounts.json";
const dryRun = __ENV.DRY_RUN === "1";
const users = dryRun ? 5 : 20;
const loginBatchSize = 5;
const loginGap = 4;
const loginBatchInterval = 4 * loginGap + 63;
const routes = ["login", "profile", "history", "report"];
const requestTimeout = "10s";

if (
  !/^https?:\/\/[^/]+$/.test(baseUrl) ||
  !/^https?:\/\/[^/]+$/.test(apiBaseUrl)
) {
  throw new Error(
    "Set BASE_URL and API_BASE_URL to the app and API HTTP(S) origins",
  );
}
if (
  dryRun &&
  (baseUrl !== DEFAULT_BASE_URL || apiBaseUrl !== "http://localhost:8710")
) {
  throw new Error(
    "DRY_RUN=1 requires local Caddy on 3810 and the local API on 8710",
  );
}

const accounts = new SharedArray("benchmark accounts", () => {
  const data = JSON.parse(open(accountsFile));
  if (
    !Array.isArray(data) ||
    data.length !== 20 ||
    new Set(data.map((account) => account.email)).size !== 20 ||
    new Set(data.map((account) => account.interviewId)).size !== 20 ||
    data.some(
      ({ email, password, interviewId }) =>
        typeof email !== "string" ||
        !email.includes("@") ||
        typeof password !== "string" ||
        !password ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(interviewId),
    )
  ) {
    throw new Error(
      "The accounts file must contain 20 distinct Candidate accounts and report IDs",
    );
  }
  return data;
});

const unexpectedFailure = new Rate("nfr_unexpected_failure");
const requestCount = new Counter("nfr_route_requests");
const thresholds = { nfr_unexpected_failure: ["rate<0.01"] };
for (const route of routes) {
  thresholds[`http_req_duration{route:${route}}`] = ["p(95)<3000"];
  thresholds[`nfr_route_requests{route:${route}}`] = [
    route === "login" ? `count==${users}` : "count>0",
  ];
}

export const options = {
  scenarios: {
    read_paths: {
      executor: "constant-vus",
      vus: users,
      duration: dryRun ? "30s" : "5m",
      gracefulStop: "10s",
    },
  },
  noCookiesReset: true,
  thresholds,
  summaryTrendStats: ["p(95)"],
};

let signedIn = false;

function record(route, ok) {
  requestCount.add(1, { route });
  unexpectedFailure.add(!ok);
}

function login(account) {
  const response = http.post(
    `${baseUrl}/api/auth/sign-in/email`,
    JSON.stringify({
      email: account.email,
      password: account.password,
    }),
    {
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      redirects: 0,
      tags: { route: "login" },
      timeout: requestTimeout,
    },
  );
  const cookies = http.cookieJar().cookiesForURL(apiBaseUrl);
  const hasSession = Object.keys(cookies).some((key) =>
    key.endsWith(".session_token"),
  );
  record("login", response.status === 200 && hasSession);
  if (response.status === 429) {
    exec.test.abort(
      "Sign-in returned HTTP 429. The shared or per-IP login budget was exhausted.",
    );
  }
  if (response.status !== 200 || !hasSession) {
    exec.test.abort(
      `Sign-in failed for VU ${exec.vu.idInTest} (HTTP ${response.status}, API session cookie ${hasSession ? "present" : "missing"})`,
    );
  }
}

function read(route, path, name, matches) {
  const response = http.get(`${apiBaseUrl}${path}`, {
    tags: { route, name },
    redirects: 0,
    timeout: requestTimeout,
  });
  let ok = false;
  if (response.status === 200) {
    try {
      ok = Boolean(matches(response.json("data")));
    } catch {
      // An invalid response body is an unexpected failure at this read path.
    }
  }
  record(route, ok);
}

export default function () {
  const index = exec.vu.idInTest - 1;
  const account = accounts[index];
  if (!signedIn) {
    // Better Auth extends the bucket window on every accepted request. Each batch needs a full idle gap.
    const delay = dryRun
      ? index * 5
      : Math.floor(index / loginBatchSize) * loginBatchInterval +
        (index % loginBatchSize) * loginGap;
    if (delay > 0) sleep(delay);
    login(account);
    signedIn = true;
  }
  read(
    "profile",
    "/profile",
    "/profile",
    (data) => data?.email === account.email,
  );
  read(
    "history",
    "/interviews",
    "/interviews",
    (data) =>
      Array.isArray(data?.items) &&
      data.items.some((item) => item.id === account.interviewId),
  );
  read(
    "report",
    `/interviews/${account.interviewId}/report`,
    "/interviews/:id/report",
    (data) =>
      data?.interview_id === account.interviewId &&
      data.status === "completed" &&
      typeof data.overall_score === "number",
  );
  sleep(1 + (index % 5) * 0.1);
}

export function handleSummary(data) {
  const lines = [
    `N-1/N-2 ${dryRun ? "local dry run" : "benchmark"} (${users} configured VUs)`,
  ];
  for (const route of routes) {
    const latency =
      data.metrics[`http_req_duration{route:${route}}`]?.values?.["p(95)"];
    const count =
      data.metrics[`nfr_route_requests{route:${route}}`]?.values?.count || 0;
    lines.push(
      `${route}: ${count} requests, p95 ${latency === undefined ? "unavailable" : `${latency.toFixed(1)} ms`}`,
    );
  }
  const failures = data.metrics.nfr_unexpected_failure?.values;
  lines.push(
    failures
      ? `unexpected failures: ${failures.passes}/${failures.passes + failures.fails} (${(100 * failures.rate).toFixed(2)}%)`
      : "unexpected failure rate: unavailable",
  );
  return { stdout: `${lines.join("\n")}\n` };
}

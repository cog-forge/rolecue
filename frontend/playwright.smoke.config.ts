import { defineConfig, devices } from "@playwright/test";

// Unmocked full-stack smoke: the API, auth, PostgreSQL and storage come from .docker/compose.e2e.yaml, whose
// proxy on :3000 sends everything except /api/auth/* to the frontend started here.
export default defineConfig({
  testDir: "./tests/real",
  workers: 1,
  // The flow writes real data once, so a retry would start from a different state.
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command:
      "cp -R public .next/standalone/ && cp -R .next/static .next/standalone/.next/ && PORT=3002 HOSTNAME=127.0.0.1 node .next/standalone/server.js",
    url: "http://127.0.0.1:3002",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

// Recruiter dashboard: when a reload fails while older figures are already on screen, show the inline error banner instead of silently keeping stale figures.
import { default as base } from "./recruiter-dashboard.mjs";

const calls = {};

export default {
  ...base,
  name: "d1229-133-dashboard-range-error",
  viewport: { width: 1280, height: 1100 },
  api(u, m, b, label) {
    if (u.pathname === "/recruiter/overview") {
      calls[label] = (calls[label] ?? 0) + 1;
      if (calls[label] > 1) {
        return {
          __status: 500,
          body: {
            success: false,
            error: { code: "INTERNAL", message: "server error" },
          },
        };
      }
    }
    return base.api(u);
  },
  async prepare(page) {
    // Default QueryClient staleTime is 60s; wait until the cached overview goes stale, then trigger a focus refetch that fails with 500.
    await page.waitForTimeout(62000);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(2000);
  },
  selector: "main",
};

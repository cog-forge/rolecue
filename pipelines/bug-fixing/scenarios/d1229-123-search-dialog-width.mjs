// Ctrl+K workspace search dialog is wider (sm:max-w-lg) instead of squeezed into 384px.
import { candidate, paged } from "./_batch-1216.mjs";

export default {
  name: "d1229-123-search-dialog-width",
  path: "/history",
  viewport: { width: 1280, height: 700 },
  user: candidate,
  api(u) {
    if (u.pathname === "/interviews") return paged([]);
  },
  async prepare(page) {
    await page.waitForTimeout(600);
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
  },
};

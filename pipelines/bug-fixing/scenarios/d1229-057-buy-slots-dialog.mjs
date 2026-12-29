import { candidate } from "./_batch-1216.mjs";

export default {
  name: "d1229-057-buy-slots-dialog",
  path: "/avatar-studio",
  viewport: { width: 1280, height: 800 },
  user: candidate,
  api(u) {
    if (u.pathname === "/inventory")
      return { capacity: 5, used: 5, available: 0, is_full: true };
    if (u.pathname === "/inventory/avatars")
      return { items: [], pagination: { limit: 12, offset: 0, total: 0 } };
    if (u.pathname === "/wallet")
      return {
        id: "w-1",
        user_id: candidate.id,
        balance: 1181,
      };
    if (u.pathname === "/public/pricing")
      return {
        practice_coins: 5,
        interview_slot_coins: 1,
        avatar_slot_coins: 1,
        marketplace_min_coins: 1,
        marketplace_max_coins: 1000000,
      };
  },
  async prepare(page) {
    await page.getByRole("button", { name: "Buy slots" }).click();
    await page.getByRole("dialog", { name: "Buy avatar slots" }).waitFor();
  },
  selector: '[role="dialog"]',
};

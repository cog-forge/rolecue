// Fund capacity form: "Buy coins" button uses the gold coin icon instead of the monochrome outline Coins icon.
import { pid, fundApi } from "./_fund.mjs";

export default {
  name: "d1229-121-gold-coin-balance",
  path: `/recruiter/job-postings/${pid}`,
  viewport: { width: 1280, height: 900 },
  api(u, m, b) {
    if (u.pathname === "/wallet")
      return {
        id: "e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1",
        user_id: "11111111-1111-4111-8111-111111111111",
        balance: 10,
      };
    return fundApi(u, m, b);
  },
  async prepare(page) {
    const input = page.locator("input[type='number']").first();
    if (await input.isVisible()) {
      await input.fill("10");
      await page.waitForTimeout(300);
    }
  },
  selector:
    "xpath=(//main//*[self::section or self::div][.//*[contains(.,'Buy coins')]])[last()]",
};

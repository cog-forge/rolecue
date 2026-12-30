// Job Board save bookmark: saved jobs highlight the bookmark icon in yellow (tone-sun) instead of brand blue.
import base from "./d1229-058-job-board-no-viewed.mjs";

export default {
  ...base,
  name: "d1229-059-saved-bookmark-yellow",
  async prepare(page) {
    await page
      .getByRole("button", { name: /^Save Backend Engineer at Lotus Systems/ })
      .first()
      .click();
  },
  selector: "ul[aria-label] > li:first-child",
};

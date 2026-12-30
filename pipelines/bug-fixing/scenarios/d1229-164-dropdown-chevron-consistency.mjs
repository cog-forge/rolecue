// Job Board filter row: all dropdowns including Location use a consistent ChevronDown icon.
const scenario = {
  name: "d1229-164-dropdown-chevron-consistency",
  path: "/jobs",
  viewport: { width: 1280, height: 760 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/job-postings/new-today-count") return { count: 0 };
    if (u.pathname === "/job-postings")
      return {
        items: [],
        pagination: { limit: 20, offset: 0, total: 0 },
      };
    if (u.pathname === "/job-postings/locations")
      return { locations: ["Ho Chi Minh City", "Hanoi", "Remote"] };
  },
  selector: "main",
};

// The card below has no mock data and is not part of this bug.
const prepare = scenario.prepare;
scenario.prepare = async (page) => {
  await prepare?.(page);
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    for (const button of document.querySelectorAll("button"))
      if (/try again/i.test(button.textContent ?? ""))
        button.closest("[class*='rounded']:not(button)")?.remove();
  });
};

export default scenario;

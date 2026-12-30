// Create Avatar Listing: required fields report "Enter between 1 and 2,000 characters." (without "(description may be empty)") and right rail shows seller guidance instead of buyer coin notice.
export default {
  name: "d1229-169-listing-validation-seller-hint",
  path: "/marketplace/my-listings/new",
  viewport: { width: 1280, height: 960 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/marketplace/eligible-avatars")
      return [
        { avatar_id: "11111111-1111-4111-8111-111111111111", name: "Nam" },
      ];
    if (u.pathname === "/avatars")
      return {
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Nam",
            personality: "",
            source: "converted",
            created_at: "2026-12-20T00:00:00Z",
            updated_at: "2026-12-20T00:00:00Z",
          },
        ],
        pagination: { limit: 20, offset: 0, total: 1 },
      };
  },
  async prepare(page) {
    const btn = page.getByRole("button", { name: /save draft/i }).first();
    if (await btn.isVisible()) await btn.click();
  },
  selector: "main",
};

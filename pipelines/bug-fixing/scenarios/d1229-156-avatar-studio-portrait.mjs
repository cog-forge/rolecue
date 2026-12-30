// Personal Avatar Studio: portraits download in parallel and render crisply without blur-skeleton veil.
export default {
  name: "d1229-156-avatar-studio-portrait",
  path: "/avatar-studio",
  viewport: { width: 1280, height: 900 },
  user: { role: "candidate", full_name: "Alex Doe" },
  api(u) {
    if (u.pathname === "/public/pricing")
      return { avatar_slot_coins: 100, question_bank_coins: 100 };
    if (u.pathname === "/inventory")
      return { capacity: 5, used: 2, available: 3, is_full: false };
    if (u.pathname === "/avatars")
      return {
        items: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Minh (own upload)",
            personality:
              "A direct panel interviewer who challenges under-specified answers.",
            source: "uploaded",
            created_at: "2026-12-24T00:00:00Z",
            updated_at: "2026-12-24T00:00:00Z",
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            name: "Nam",
            personality:
              "A technical interviewer who asks for a concrete example and trade-offs.",
            source: "converted",
            created_at: "2026-09-20T00:00:00Z",
            updated_at: "2026-09-20T00:00:00Z",
          },
        ],
        pagination: { limit: 20, offset: 0, total: 2 },
      };
  },
  selector: "main",
};

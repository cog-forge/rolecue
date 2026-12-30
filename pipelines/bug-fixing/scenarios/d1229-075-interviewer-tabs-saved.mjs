import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const avatarId = id(2, "e");
const voiceId = id(3, "e");

export default {
  name: "d1229-075-interviewer-tabs-saved",
  path: `/interviews/new/interviewer?roleProfileId=${profileId}`,
  viewport: { width: 1280, height: 820 },
  user: candidate,
  api(u) {
    if (u.pathname === `/role-profiles/${profileId}`)
      return {
        id: profileId,
        title: "Backend Engineer",
        status: "confirmed",
        requirements: [],
        created_at: "2026-12-20T08:00:00Z",
        updated_at: "2026-12-20T08:00:00Z",
      };
    if (u.pathname === `/interview-setups/practice/${profileId}`)
      return {
        mode: "practice",
        role_profile_id: profileId,
        target_title: "Backend Engineer",
        avatar: { id: avatarId, name: "Minh (own upload)" },
        voice: { id: voiceId, name: "Sonia" },
        environment: null,
        saved: true,
        ready: false,
        blockers: [{ code: "environment_required", field: "environment" }],
      };
    if (u.pathname === "/inventory/avatars")
      return {
        items: [
          {
            id: avatarId,
            name: "Minh (own upload)",
            personality: "Direct panel interviewer.",
            source: "uploaded",
            created_at: "2026-12-20T08:00:00Z",
            updated_at: "2026-12-20T08:00:00Z",
          },
        ],
        pagination: { limit: 12, offset: 0, total: 1 },
      };
    if (u.pathname === "/voices")
      return {
        items: [
          {
            id: voiceId,
            name: "Sonia",
            locale: "en-GB",
            gender: "Female",
            provider: "azure",
            is_active: true,
          },
        ],
        pagination: { total: 1 },
      };
  },
  async prepare(page) {
    await page.getByRole("tab", { name: /Voice/ }).click();
  },
  selector: "main",
};

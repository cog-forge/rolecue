// Choose your interviewer: selecting a choice no longer renders a "Saved" status row or empty gap below the tabs.
import { candidate, id } from "./_batch-1216.mjs";

const profileId = id(1, "c");
const avatarId = id(2, "c");
const voiceId = id(3, "c");

export default {
  name: "d1229-077-interviewer-no-saved-status",
  path: `/interviews/new/interviewer?roleProfileId=${profileId}`,
  viewport: { width: 1280, height: 820 },
  user: candidate,
  api(u, method, body) {
    if (u.pathname === `/role-profiles/${profileId}`)
      return {
        id: profileId,
        title: "Backend Engineer",
        status: "confirmed",
        requirements: [],
        created_at: "2026-12-20T08:00:00Z",
        updated_at: "2026-12-20T08:00:00Z",
      };
    if (u.pathname === `/interview-setups/practice/${profileId}`) {
      if (method === "PUT")
        return {
          mode: "practice",
          role_profile_id: profileId,
          target_title: "Backend Engineer",
          avatar: body?.avatar_id
            ? { id: body.avatar_id, name: "Minh (own upload)" }
            : null,
          voice: body?.voice_id ? { id: body.voice_id, name: "Sonia" } : null,
          environment: body?.environment ?? "silicon-valley-3d",
          saved: true,
          ready: true,
          blockers: [],
        };
      return {
        mode: "practice",
        role_profile_id: profileId,
        target_title: "Backend Engineer",
        avatar: { id: avatarId, name: "Minh (own upload)" },
        voice: { id: voiceId, name: "Sonia" },
        environment: "silicon-valley-3d",
        saved: true,
        ready: true,
        blockers: [],
      };
    }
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
    await page.getByRole("tab", { name: /Room/ }).click();
    await page
      .locator('button[role="radio"][value="executive-3d"]')
      .click();
  },
  selector: "main",
};

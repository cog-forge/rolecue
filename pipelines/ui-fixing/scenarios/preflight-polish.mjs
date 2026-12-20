import { candidate, id, listed } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const avatarId = id(1, "a");
const voiceId = id(2, "b");

export default {
  name: "preflight-polish",
  path: `/interviews/new/preflight?roleProfileId=${profileId}`,
  viewport: { width: 1280, height: 900 },
  user: candidate,
  api(u, method) {
    if (u.pathname === `/role-profiles/${profileId}`) {
      return {
        id: profileId,
        title: "Backend Engineer Intern (Go), Payments Platform",
        hasOriginalDocument: false,
        rawText: "Go, Gin",
        seniorityLevel: "intern",
        requirements: [],
        refinementNote: "",
        status: "confirmed",
        createdAt: "2026-12-20T12:00:00Z",
      };
    }
    if (u.pathname === `/interview-setups/practice/${profileId}`) {
      return {
        mode: "practice",
        role_profile_id: profileId,
        target_title: "Backend Engineer Intern (Go), Payments Platform",
        avatar: { id: avatarId, name: "Minh (own upload)" },
        voice: { id: voiceId, name: "Jenny" },
        environment: "silicon-valley-3d",
        locked_fields: [],
        saved: true,
        ready: true,
        blockers: [],
      };
    }
    if (u.pathname === `/inventory/avatars/${avatarId}`) {
      return {
        id: avatarId,
        name: "Minh (own upload)",
        description: "A direct panel interviewer.",
        thumbnail_url: null,
        source: "upload",
      };
    }
    if (u.pathname === "/wallet") {
      return {
        id: id(9, "d"),
        user_id: id(1, "u"),
        balance: 1181,
      };
    }
    if (u.pathname === "/public/prices") {
      return {
        practice_coins: 5,
        cv_review_coins: 2,
        custom_avatar_slot_coins: 50,
        coin_vnd: 1000,
      };
    }
    if (u.pathname === "/interviews" && method === "GET") return listed([]);
  },
  selector: "main",
};

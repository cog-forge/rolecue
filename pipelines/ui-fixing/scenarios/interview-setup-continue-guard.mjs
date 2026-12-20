import { candidate, id, listed } from "./_batch-1216.mjs";

const profileId = id(1, "e");
const avatar1 = id(1, "a");
const avatar2 = id(2, "a");
const voices = [
  { id: id(1, "b"), name: "Guy", locale: "en-US", gender: "Male", is_active: true },
  { id: id(2, "b"), name: "Jenny", locale: "en-US", gender: "Female", is_active: true },
  { id: id(3, "b"), name: "Ryan", locale: "en-GB", gender: "Male", is_active: true },
  { id: id(4, "b"), name: "Sonia", locale: "en-GB", gender: "Female", is_active: true },
];

export function setupApi(u, method) {
  if (u.pathname === `/interview-setups/practice/${profileId}`) {
    return {
      mode: "practice",
      role_profile_id: profileId,
      target_title: "Backend Engineer Intern (Go)",
      avatar: { id: avatar1, name: "Minh (own upload)" },
      voice: null,
      environment: null,
      locked_fields: [],
      saved: true,
      ready: false,
      blockers: [
        { code: "voice_required", field: "voice" },
        { code: "environment_required", field: "environment" },
      ],
    };
  }
  if (u.pathname === "/inventory/avatars") {
    return listed([
      {
        id: avatar1,
        name: "Minh (own upload)",
        description: "A direct panel interviewer who challenges under-specified answers.",
        thumbnail_url: null,
        source: "upload",
      },
      {
        id: avatar2,
        name: "Nam",
        description: "A technical interviewer who asks for a concrete example and trade-offs.",
        thumbnail_url: null,
        source: "catalog",
      },
    ]);
  }
  if (u.pathname === "/voices") return listed(voices);
  if (u.pathname === "/interviews" && method === "GET") return listed([]);
}

export default {
  name: "interview-setup-continue-guard",
  path: `/interviews/new/interviewer?roleProfileId=${profileId}`,
  viewport: { width: 1280, height: 860 },
  user: candidate,
  api: setupApi,
  selector: "main",
};

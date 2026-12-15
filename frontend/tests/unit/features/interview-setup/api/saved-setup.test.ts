import { beforeEach, expect, it, vi } from "vitest";
import {
  getSavedSetup,
  putSavedSetup,
  saveBody,
} from "@/features/interview-setup/api/saved-setup";
import { roomBackgrounds } from "@/features/interview/components/room-backgrounds";
import {
  applicationId,
  envelope,
  miaId,
  practiceView,
  profileId,
  recruitmentView,
} from "../saved-setup-fixtures";

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, put: mocks.put },
}));

const practice = { mode: "practice", roleProfileId: profileId } as const;
const recruitment = { mode: "recruitment", applicationId } as const;

beforeEach(() => {
  mocks.get.mockReset();
  mocks.put.mockReset();
});

it("reads the practice and recruitment views by their own paths", async () => {
  mocks.get.mockResolvedValueOnce(envelope(practiceView()));
  mocks.get.mockResolvedValueOnce(envelope(recruitmentView()));
  expect((await getSavedSetup(practice)).mode).toBe("practice");
  expect((await getSavedSetup(recruitment)).mode).toBe("recruitment");
  expect(mocks.get.mock.calls.map((call) => call[0])).toEqual([
    `/interview-setups/practice/${profileId}`,
    `/interview-setups/recruitment/${applicationId}`,
  ]);
});

it("sends the full replace for practice and only the environment for recruitment", async () => {
  const draft = { avatarId: miaId, voiceId: null, environment: "executive-3d" };
  expect(saveBody(practice, draft)).toEqual({
    avatar_id: miaId,
    voice_id: null,
    environment: "executive-3d",
  });
  expect(saveBody(recruitment, draft)).toEqual({ environment: "executive-3d" });
  mocks.put.mockResolvedValue(envelope(recruitmentView()));
  await putSavedSetup(recruitment, draft);
  expect(mocks.put).toHaveBeenCalledWith(
    `/interview-setups/recruitment/${applicationId}`,
    { environment: "executive-3d" },
  );
});

it("rejects an answer that is not a setup view", async () => {
  mocks.get.mockResolvedValue(envelope({ mode: "practice" }));
  await expect(getSavedSetup(practice)).rejects.toThrow();
});

it("keeps Executive first and scopes assets to each unique room", () => {
  expect(roomBackgrounds[0].id).toBe("executive-3d");
  expect(new Set(roomBackgrounds.map((room) => room.id)).size).toBe(
    roomBackgrounds.length,
  );
  for (const room of roomBackgrounds) {
    expect(room.id).toBe(room.scene + "-3d");
    expect(room.pack.asset).toBe("/rooms/" + room.scene + "/room.glb");
    expect(room.pack.environment).toBe(
      "/rooms/" + room.scene + "/lighting.hdr",
    );
  }
});

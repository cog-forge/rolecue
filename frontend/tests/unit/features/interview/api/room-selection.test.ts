import { expect, it, vi } from "vitest";
import { getRoomDetails } from "@/features/interview/api/room-details";
import {
  practiceView,
  recruitmentView,
} from "../../interview-setup/saved-setup-fixtures";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ apiClient: { get } }));
vi.mock("@/features/interview/components/room-backgrounds", () => ({
  roomBackgrounds: [{ id: "executive-3d" }, { id: "test-3d" }],
}));
const id = "aaaaaaaa-aaaa-4aaa-8aaa-000000000053";
for (const type of ["practice", "recruitment"] as const) {
  it(`selects the saved ${type} room when multiple rooms exist`, async () => {
    const setup = type === "practice" ? practiceView() : recruitmentView();
    get.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id,
          type,
          avatar_id: null,
          application_id: id,
          role_profile_id: id,
        },
      },
    });
    get.mockResolvedValueOnce({
      data: { success: true, data: { ...setup, environment: "test-3d" } },
    });
    expect(await getRoomDetails(id)).toMatchObject({ environment: "test-3d" });
    expect(get).toHaveBeenLastCalledWith(
      `/interview-setups/${type}/${id}`,
      expect.anything(),
    );
  });
}

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  PreparationUnfinishedError,
  awaitRoleConfirmation,
  confirmationInFlight,
  forgetConfirmation,
  rememberConfirmation,
} from "@/features/role-profile/api/confirmation";

const mocks = vi.hoisted(() => ({ post: vi.fn(), getRoleProfile: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: mocks.post } }));
vi.mock("@/features/role-profile/api/requests", () => ({
  getRoleProfile: mocks.getRoleProfile,
}));

const id = "33333333-3333-4333-8333-333333333333";
const json = (status: number, body: unknown) => ({
  status,
  headers: { "content-type": "application/json" },
  data: JSON.stringify(body),
  config: {},
  request: {},
});
const generating = json(409, {
  success: false,
  error: { code: "ROADMAP_GENERATING", message: "busy" },
});

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
  mocks.post.mockReset();
  mocks.getRoleProfile.mockReset();
});
afterEach(() => vi.useRealTimers());

it("waits for the confirmation another request is still preparing", async () => {
  mocks.post.mockResolvedValue(generating);
  mocks.getRoleProfile
    .mockResolvedValueOnce({ id, status: "review" })
    .mockResolvedValueOnce({ id, status: "confirmed" });
  const result = awaitRoleConfirmation(id, () => undefined);
  await vi.advanceTimersByTimeAsync(8_000);
  await expect(result).resolves.toMatchObject({ status: "confirmed" });
  expect(mocks.getRoleProfile).toHaveBeenCalledTimes(2);
});

it("gives up when the earlier request never confirms the profile", async () => {
  mocks.post.mockResolvedValue(generating);
  mocks.getRoleProfile.mockResolvedValue({ id, status: "review" });
  const result = awaitRoleConfirmation(id, () => undefined);
  const settled = expect(result).rejects.toBeInstanceOf(
    PreparationUnfinishedError,
  );
  await vi.advanceTimersByTimeAsync(215_000);
  await settled;
});

it("does not wait on other failures", async () => {
  mocks.post.mockResolvedValue(
    json(422, { success: false, error: { code: "VALIDATION_FAILED" } }),
  );
  await expect(
    awaitRoleConfirmation(id, () => undefined),
  ).rejects.toMatchObject({ response: { status: 422 } });
  expect(mocks.getRoleProfile).not.toHaveBeenCalled();
});

it("remembers a confirmation for this tab for a limited time", () => {
  expect(confirmationInFlight(id)).toBe(false);
  rememberConfirmation(id);
  expect(confirmationInFlight(id)).toBe(true);
  vi.advanceTimersByTime(211_000);
  expect(confirmationInFlight(id)).toBe(false);
  rememberConfirmation(id);
  forgetConfirmation(id);
  expect(confirmationInFlight(id)).toBe(false);
});

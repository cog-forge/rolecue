import { roomBackgrounds } from "@/features/interview/components/room-backgrounds";
import {
  getSavedSetup,
  type SetupTarget,
} from "@/features/interview-setup/api/saved-setup";
import { z } from "zod";
import { apiClient } from "@/lib/api/client";

/** Read-only room context for the saved avatar. No questions, turns or lifecycle mutations.
 * completed_at tells a recruitment room whether to record or to finish the upload. */
export const roomDetailsSchema = z.object({
  id: z.uuid(),
  type: z.enum(["practice", "recruitment"]),
  avatar_id: z.uuid().nullable(),
  // The setup this session was started from: a practice session's Role Profile or a recruitment
  // session's Application. They tell the room which saved room to open on.
  role_profile_id: z
    .uuid()
    .nullish()
    .transform((value) => value ?? null),
  application_id: z
    .uuid()
    .nullish()
    .transform((value) => value ?? null),
  completed_at: z.iso
    .datetime({ offset: true })
    .nullish()
    .transform((value) => value ?? null),
  // How it ended: the room reads it when the socket did not say (the session ended while it was away).
  end_reason: z
    .enum(["completed", "left", "abandoned", "timed_out", "stopped_early"])
    .nullish()
    .catch(null)
    .transform((value) => value ?? null),
});
export type RoomDetails = z.infer<typeof roomDetailsSchema>;
const envelope = z.object({
  success: z.literal(true),
  data: roomDetailsSchema,
});
export async function getRoomDetails(
  id: string,
  signal?: AbortSignal,
): Promise<RoomDetails & { environment?: string | null }> {
  const response = await apiClient.get<unknown>(
    `/interviews/${encodeURIComponent(id)}`,
    { signal },
  );
  const details = envelope.parse(response.data).data;
  if (roomBackgrounds.length < 2) return details;
  let target: SetupTarget | undefined;
  if (details.type === "practice" && details.role_profile_id)
    target = { mode: "practice", roleProfileId: details.role_profile_id };
  if (details.type === "recruitment" && details.application_id)
    target = { mode: "recruitment", applicationId: details.application_id };
  if (!target) return details;
  // A deleted draft or unavailable setup must never block a live interview.
  try {
    const timeout = AbortSignal.timeout(2500);
    const setup = await getSavedSetup(
      target,
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    );
    return { ...details, environment: setup.environment };
  } catch {
    signal?.throwIfAborted();
    return details;
  }
}

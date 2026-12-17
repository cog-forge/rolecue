import { apiClient } from "@/lib/api/client";
import { uploadToStorage } from "@/lib/api/storage-upload";
import {
  profileEnvelopeSchema,
  type ProfilePatch,
} from "../schemas/profile-schema";

export const profileKeys = {
  me: (userId: string) => ["profile", "me", userId] as const,
};

export type ProfilePhotoUpload = {
  file: File;
  onProgress: (percent: number) => void;
};

export type ProfileUpdate = { patch: ProfilePatch; photo?: ProfilePhotoUpload };
export async function getMyProfile(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/profile", { signal });
  return profileEnvelopeSchema.parse(response.data).data;
}
export async function updateMyProfile({ patch, photo }: ProfileUpdate) {
  let payload = patch;
  if (photo) {
    const { file, onProgress } = photo;
    // The PATCH below completes the upload: the server verifies the photo and attaches it.
    const id = await uploadToStorage(
      "/profile/photo-uploads",
      { content_type: file.type, size_bytes: file.size },
      file,
      { onProgress },
    );
    payload = { ...patch, photo_upload_id: id };
  }
  const response = photo
    ? await apiClient.patch<unknown>("/profile", payload, { timeout: 35_000 })
    : await apiClient.patch<unknown>("/profile", payload);
  return profileEnvelopeSchema.parse(response.data).data;
}

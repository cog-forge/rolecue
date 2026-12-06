import { apiClient } from "@/lib/api/client";
import {
  businessSettingsEnvelopeSchema,
  type SettingValues,
} from "../schemas/business-settings-schema";

export const businessSettingsKeys = {
  all: (userId: string) => ["admin-business-settings", userId] as const,
};

export async function getBusinessSettings(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/admin/business-settings", {
    signal,
  });
  return businessSettingsEnvelopeSchema.parse(response.data).data;
}

// expectedVersion is the version the Admin loaded (0 before the first save). Any other current version is a
// 409 BUSINESS_SETTINGS_VERSION_CONFLICT and nothing is written. The save appends a new version and always
// carries the complete set of values.
export async function saveBusinessSettings(
  expectedVersion: number,
  values: SettingValues,
) {
  const response = await apiClient.put<unknown>("/admin/business-settings", {
    expected_version: expectedVersion,
    values,
  });
  return businessSettingsEnvelopeSchema.parse(response.data).data;
}

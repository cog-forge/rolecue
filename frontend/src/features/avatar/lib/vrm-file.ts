import { z } from "zod";

// AVATAR_MAX_OUTPUT_BYTES (API default). The API enforces it; the screen only says it before the upload starts.
export const vrmMaxBytes = 100 * 1024 * 1024;
export const vrmContentType = "model/gltf-binary";

// The first things a binary glTF holds: a 12-byte header and the JSON chunk. The API reads the same bytes
// first and refuses early; the browser does it too so the person sees the licence and any problem before
// a 100 MiB upload starts. The API stays authoritative.
const jsonChunkLimit = 4 * 1024 * 1024;

export type VrmRefusal = Extract<
  VrmReason,
  | "too_large"
  | "empty"
  | "invalid_container"
  | "not_vrm"
  | "vrm0_unsupported"
  | "spec_version_unsupported"
>;

// Every reason the API can answer with (error.details.reason), plus the ones only the browser raises.
export const vrmReasons = [
  "too_large",
  "empty",
  "invalid_container",
  "not_vrm",
  "vrm0_unsupported",
  "spec_version_unsupported",
  "external_reference",
  "invalid_reference",
  "missing_humanoid_bone",
  "too_complex",
  "texture_too_large",
  "texture_format_unsupported",
] as const;
export type VrmReason = (typeof vrmReasons)[number];

export function knownVrmReason(reason: string | null): VrmReason | "generic" {
  return (vrmReasons as readonly string[]).includes(reason ?? "")
    ? (reason as VrmReason)
    : "generic";
}

export type VrmPreviewInfo = {
  name: string;
  authors: string[];
  licenseUrl: string;
  lipSync: boolean;
  /** The model's own licence reserves it for its author (avatarPermission "onlyAuthor"). */
  authorOnly: boolean;
};

export type VrmInspection =
  { ok: true; info: VrmPreviewInfo } | { ok: false; reason: VrmRefusal };

const lipSyncPresets = ["aa", "ih", "ou", "ee", "oh"];

const documentSchema = z.object({
  extensions: z
    .object({
      VRM: z.unknown().optional(),
      VRMC_vrm: z
        .object({
          specVersion: z.string().optional(),
          meta: z
            .object({
              name: z.string().optional(),
              authors: z.array(z.string()).optional(),
              licenseUrl: z.string().optional(),
              avatarPermission: z.string().optional(),
            })
            .optional(),
          expressions: z
            .object({ preset: z.record(z.string(), z.unknown()).optional() })
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

function safeHttpUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

export async function inspectVrmFile(file: File): Promise<VrmInspection> {
  if (file.size <= 0) return { ok: false, reason: "empty" };
  if (file.size > vrmMaxBytes) return { ok: false, reason: "too_large" };
  const head = new DataView(await file.slice(0, 20).arrayBuffer());
  // "glTF", version 2, then the first chunk, which must be JSON.
  if (
    head.byteLength < 20 ||
    head.getUint32(0, true) !== 0x46546c67 ||
    head.getUint32(4, true) !== 2 ||
    head.getUint32(16, true) !== 0x4e4f534a
  )
    return { ok: false, reason: "invalid_container" };
  const jsonLength = head.getUint32(12, true);
  if (jsonLength > jsonChunkLimit || 20 + jsonLength > file.size)
    return { ok: false, reason: "invalid_container" };
  let parsed: z.infer<typeof documentSchema>;
  try {
    const text = await file.slice(20, 20 + jsonLength).text();
    parsed = documentSchema.parse(JSON.parse(text));
  } catch {
    return { ok: false, reason: "invalid_container" };
  }
  const vrm = parsed.extensions?.VRMC_vrm;
  if (!vrm)
    return {
      ok: false,
      reason: parsed.extensions?.VRM ? "vrm0_unsupported" : "not_vrm",
    };
  if (!vrm.specVersion?.startsWith("1."))
    return { ok: false, reason: "spec_version_unsupported" };
  const presets = vrm.expressions?.preset ?? {};
  return {
    ok: true,
    info: {
      name: vrm.meta?.name?.trim() ?? "",
      authors: (vrm.meta?.authors ?? []).map((a) => a.trim()).filter(Boolean),
      licenseUrl: safeHttpUrl(vrm.meta?.licenseUrl),
      lipSync: lipSyncPresets.every((name) => name in presets),
      authorOnly: vrm.meta?.avatarPermission === "onlyAuthor",
    },
  };
}

import { describe, expect, it } from "vitest";
import {
  inspectVrmFile,
  knownVrmReason,
  vrmMaxBytes,
} from "@/features/avatar/lib/vrm-file";

// A binary glTF: 12-byte header, then a JSON chunk padded to 4 bytes.
function glb(document: unknown, name = "model.vrm") {
  const json = new TextEncoder().encode(
    typeof document === "string" ? document : JSON.stringify(document),
  );
  const padded = Math.ceil(json.length / 4) * 4;
  const bytes = new Uint8Array(20 + padded).fill(0x20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(json, 20);
  return new File([bytes], name);
}

const vrm1 = (extra: object = {}) => ({
  asset: { version: "2.0" },
  extensions: {
    VRMC_vrm: {
      specVersion: "1.0",
      meta: {
        name: "Mia",
        authors: ["Ann", " "],
        licenseUrl: "https://vrm.dev/licenses/1.0/",
      },
      expressions: { preset: { aa: {}, ih: {}, ou: {}, ee: {}, oh: {} } },
      ...extra,
    },
  },
});

describe("inspectVrmFile", () => {
  it("reads the licence and lip-sync of a VRM 1.0", async () => {
    await expect(inspectVrmFile(glb(vrm1()))).resolves.toEqual({
      ok: true,
      info: {
        name: "Mia",
        authors: ["Ann"],
        licenseUrl: "https://vrm.dev/licenses/1.0/",
        lipSync: true,
        authorOnly: false,
      },
    });
  });

  it("flags a model whose own licence reserves it for its author", async () => {
    const only = await inspectVrmFile(
      glb(vrm1({ meta: { name: "Mine", avatarPermission: "onlyAuthor" } })),
    );
    expect(only).toMatchObject({ ok: true, info: { authorOnly: true } });
    for (const permission of ["everyone", "onlyAuthorized", undefined]) {
      const other = await inspectVrmFile(
        glb(vrm1({ meta: { name: "Open", avatarPermission: permission } })),
      );
      expect(other).toMatchObject({ ok: true, info: { authorOnly: false } });
    }
  });

  it("accepts a model without lip-sync or a licence", async () => {
    const result = await inspectVrmFile(
      glb(vrm1({ expressions: undefined, meta: { name: "Bare" } })),
    );
    expect(result).toEqual({
      ok: true,
      info: {
        name: "Bare",
        authors: [],
        licenseUrl: "",
        lipSync: false,
        authorOnly: false,
      },
    });
  });

  it("never offers a licence link that is not http(s)", async () => {
    const result = await inspectVrmFile(
      glb(vrm1({ meta: { licenseUrl: "javascript:alert(1)" } })),
    );
    expect(result).toMatchObject({ ok: true, info: { licenseUrl: "" } });
  });

  it.each([
    [
      "a VRM 0.x model",
      glb({ extensions: { VRM: { specVersion: "0.0" } } }),
      "vrm0_unsupported",
    ],
    ["a plain glTF", glb({ asset: { version: "2.0" } }), "not_vrm"],
    [
      "a future spec version",
      glb(vrm1({ specVersion: "2.0" })),
      "spec_version_unsupported",
    ],
    ["JSON that does not parse", glb("{not json}"), "invalid_container"],
    [
      "a file that is not a glTF",
      new File(["just some text, long enough to read"], "a.vrm"),
      "invalid_container",
    ],
    ["an empty file", new File([], "a.vrm"), "empty"],
  ])("refuses %s", async (_, file, reason) => {
    await expect(inspectVrmFile(file)).resolves.toEqual({ ok: false, reason });
  });

  it("refuses a file over the size limit without reading it", async () => {
    const big = { size: vrmMaxBytes + 1, slice: () => assertUnread() };
    await expect(inspectVrmFile(big as unknown as File)).resolves.toEqual({
      ok: false,
      reason: "too_large",
    });
  });

  it("refuses a JSON chunk that claims more bytes than the file has", async () => {
    const file = glb(vrm1());
    const bytes = new Uint8Array(await file.arrayBuffer());
    new DataView(bytes.buffer).setUint32(12, bytes.length * 2, true);
    await expect(inspectVrmFile(new File([bytes], "a.vrm"))).resolves.toEqual({
      ok: false,
      reason: "invalid_container",
    });
  });
});

function assertUnread(): never {
  throw new Error("the file must not be read");
}

describe("knownVrmReason", () => {
  it("keeps the reasons the screen has copy for and falls back for others", () => {
    expect(knownVrmReason("missing_humanoid_bone")).toBe(
      "missing_humanoid_bone",
    );
    expect(knownVrmReason("something_new")).toBe("generic");
    expect(knownVrmReason(null)).toBe("generic");
  });
});

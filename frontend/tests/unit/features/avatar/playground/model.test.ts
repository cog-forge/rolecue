import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/dev/avatar-playground/model/[id]/route";

const id = "12345678-1234-4234-8234-123456789001";
function read(key = id) {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:8080");
  return GET(
    new Request("http://localhost/dev/avatar-playground/model/" + key, {
      headers: { cookie: "session=test" },
    }),
    { params: Promise.resolve({ id: key }) },
  );
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("only accepts inventory IDs and respects a denied grant", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  expect((await read("invalid")).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await read()).status).toBe(403);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("calls the API at its internal address when one is set", async () => {
  vi.stubEnv("API_INTERNAL_URL", "http://api:8080");
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await read();
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    "http://api:8080/inventory/avatars/" + id,
  );
});
it("streams a private model without sending session cookies to storage", async () => {
  const stamp = new Date().toISOString();
  const url = "https://storage.example.com/model.vrm";
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          id,
          name: "A",
          personality: "Test",
          created_at: stamp,
          updated_at: stamp,
          model_access: {
            method: "GET",
            url,
            headers: {},
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
        },
      }),
    )
    .mockResolvedValueOnce(new Response("glTF"));
  vi.stubGlobal("fetch", fetcher);
  const response = await read();
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    "http://localhost:8080/inventory/avatars/" + id,
    expect.objectContaining({ headers: { cookie: "session=test" } }),
  );
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    url,
    expect.objectContaining({
      headers: {},
      credentials: "omit",
      redirect: "error",
    }),
  );
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.text()).toBe("glTF");
});

it("requires a Go session before serving either local comparison file", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetcher);
  for (const key of ["before", "after"]) {
    expect((await read(key)).status).toBe(401);
    expect(fetcher).toHaveBeenLastCalledWith(
      "http://localhost:8080/auth/me",
      expect.objectContaining({ headers: { cookie: "session=test" } }),
    );
  }
});

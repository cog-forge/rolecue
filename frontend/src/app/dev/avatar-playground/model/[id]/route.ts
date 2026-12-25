import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { meSchema } from "@/features/auth/schemas/session-schema";
import { z } from "zod";
import { getApiBaseUrl } from "@/lib/api/config";
import { avatarDetailEnvelopeSchema } from "@/features/avatar/schemas/avatar-schema";

// Worktree ports aren't on the bucket CORS list. Use the Go API for inventory IDs.
// The Go API checks ownership and signs a GET. Never forward user cookies to storage.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (process.env.NODE_ENV !== "development")
    return new Response(null, { status: 404 });
  const { id } = await params;
  const local = id === "before" || id === "after";
  if (!local && !z.uuid().safeParse(id).success)
    return new Response(null, { status: 400 });
  const options = {
    signal: request.signal,
    cache: "no-store",
    redirect: "error",
  } as const;
  try {
    // In Docker, localhost is this container, so Compose passes the API's internal address.
    const base = process.env.API_INTERNAL_URL || getApiBaseUrl();
    if (!base) return new Response(null, { status: 503 });
    const headers = { cookie: request.headers.get("cookie") ?? "" };
    // Resolve the local pair from the authenticated user, never a client-supplied directory.
    if (local) {
      const session = await fetch(base + "/auth/me", { ...options, headers });
      if (!session.ok) return new Response(null, { status: session.status });
      const { data: user } = meSchema.parse(await session.json());
      const bytes = await readFile(
        join(
          process.cwd(),
          ".cache",
          "avatar-playground",
          user.id,
          id + ".vrm",
        ),
      ).catch(() => null);
      return bytes
        ? modelResponse(new Uint8Array(bytes))
        : new Response(null, { status: 404 });
    }
    const detail = await fetch(base + "/inventory/avatars/" + id, {
      ...options,
      headers,
    });
    if (!detail.ok) return new Response(null, { status: detail.status });
    const { data } = avatarDetailEnvelopeSchema.parse(await detail.json());
    if (data.id !== id) return new Response(null, { status: 502 });
    const grant = data.model_access;
    const file = await fetch(grant.url, {
      ...options,
      headers: grant.headers,
      credentials: "omit",
    });
    if (!file.ok) return new Response(null, { status: 502 });
    return modelResponse(file.body);
  } catch {
    return new Response(null, { status: 502 });
  }
}

function modelResponse(body: BodyInit | null) {
  return new Response(body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

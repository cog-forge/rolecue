import { AxiosError, type AxiosResponse } from "axios";
import { z } from "zod";
import { apiClient } from "@/lib/api/client";
import { readApiError } from "@/lib/i18n/api-errors";
import { profileEnvelopeSchema } from "../schemas/role-profile-schema";
import { getRoleProfile } from "./requests";

const streamType = "text/event-stream";
const phaseSchema = z.enum(["topics", "questions", "publishing"]);
const confirmationEventSchema = z.union([
  z.object({ phase: phaseSchema }),
  z.object({ status: z.number().int().min(200).max(599), result: z.unknown() }),
]);

export type PreparationPhase = z.infer<typeof phaseSchema>;

function confirmedProfile(response: AxiosResponse<unknown>, data: unknown) {
  if (response.status >= 400) {
    throw new AxiosError(
      "Role confirmation failed",
      undefined,
      response.config,
      response.request,
      { ...response, data },
    );
  }
  return profileEnvelopeSchema.parse(data).data;
}

export async function confirmRoleProfile(
  id: string,
  onPhase: (phase: PreparationPhase) => void,
) {
  const response = await apiClient.post<ReadableStream<Uint8Array>>(
    `/role-profiles/${encodeURIComponent(id)}/confirm`,
    undefined,
    {
      adapter: "fetch",
      // axios 1.20's fetch adapter adds `User-Agent: axios/<version>` unless the header is already set. That header
      // is not CORS-safelisted and not in the API's Access-Control-Allow-Headers, so Firefox's preflight failed
      // ("CORS Missing Allow Header") and the confirmation never reached the API. `false` keeps it off the request.
      headers: { Accept: streamType, "User-Agent": false },
      responseType: "stream",
      timeout: 210_000,
      validateStatus: () => true,
    },
  );

  // Older servers and failures before the stream starts still return JSON.
  if (!String(response.headers["content-type"]).startsWith(streamType)) {
    const data: unknown = await new Response(response.data)
      .json()
      .catch(() => null);
    return confirmedProfile(response, data);
  }

  const reader = response.data.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done)
        throw new Error("Role confirmation ended without a result");
      pending += decoder.decode(chunk.value, { stream: true });
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        newline = pending.indexOf("\n");
        // RoleCue emits one JSON data line per event.
        if (!line.startsWith("data: ")) continue;
        const event = confirmationEventSchema.parse(JSON.parse(line.slice(6)));
        if ("phase" in event) onPhase(event.phase);
        else {
          return confirmedProfile(
            { ...response, status: event.status },
            event.result,
          );
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

// The API keeps preparing the roadmap when the page that asked for it is reloaded or closed. This tab remembers the
// confirmation it started, so a reload waits for that work instead of showing the review form again.
const resumeWindow = 210_000;
const pollEvery = 4_000;
const resumeKey = (id: string) => `rolecue:role-confirmation:${id}`;

export function rememberConfirmation(id: string) {
  try {
    window.sessionStorage.setItem(resumeKey(id), String(Date.now()));
  } catch {
    // Storage can be unavailable (private mode, quota); a reload then shows the review form as before.
  }
}

export function forgetConfirmation(id: string) {
  try {
    window.sessionStorage.removeItem(resumeKey(id));
  } catch {
    // See rememberConfirmation.
  }
}

export function confirmationInFlight(id: string) {
  try {
    const started = Number(window.sessionStorage.getItem(resumeKey(id)));
    return started > 0 && Date.now() - started < resumeWindow;
  } catch {
    return false;
  }
}

// The earlier request did not confirm the profile in time: it most likely failed after its page was reloaded.
export class PreparationUnfinishedError extends Error {
  constructor() {
    super("The roadmap prepared by an earlier request did not finish in time");
    this.name = "PreparationUnfinishedError";
  }
}

// Confirms the profile. When an earlier request is still preparing its roadmap, the API answers
// ROADMAP_GENERATING: wait for that request to finish instead of failing.
export async function awaitRoleConfirmation(
  id: string,
  onPhase: (phase: PreparationPhase) => void,
) {
  try {
    return await confirmRoleProfile(id, onPhase);
  } catch (error) {
    if (readApiError(error).code !== "ROADMAP_GENERATING") throw error;
    const deadline = Date.now() + resumeWindow;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, pollEvery));
      const profile = await getRoleProfile(id);
      if (profile.status === "confirmed") return profile;
    }
    throw new PreparationUnfinishedError();
  }
}

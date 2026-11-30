import { z } from "zod";
import { apiClient } from "@/lib/api/client";

// The preflight speech check: a short recording goes through the same speech-to-text engine as the live
// interview and the words heard come back. No session, no coins; nothing is kept on the server.
const speechCheckSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), text: z.string() }),
  z.object({ status: z.literal("no_speech") }),
  z.object({ status: z.literal("unavailable") }),
]);

const envelopeSchema = z.object({
  success: z.literal(true),
  data: speechCheckSchema,
});

export type SpeechCheckResult = z.infer<typeof speechCheckSchema>;

// The body is the recording itself (raw bytes), sent with the type the recorder produced.
export async function checkSpeech(
  audio: Blob,
  signal?: AbortSignal,
): Promise<SpeechCheckResult> {
  const response = await apiClient.post<unknown>(
    "/interviews/speech-check",
    audio,
    { headers: { "Content-Type": audio.type }, signal },
  );
  return envelopeSchema.parse(response.data).data;
}

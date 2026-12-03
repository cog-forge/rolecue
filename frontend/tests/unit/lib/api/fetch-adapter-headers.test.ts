import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// axios's fetch adapter adds `User-Agent: axios/<version>` to every request. The header is not CORS-safelisted and
// the API's Access-Control-Allow-Headers does not list it, so the browser's preflight failed and the request never
// reached the API. Every call that uses adapter "fetch" must keep that header off.
function sentHeaders(call: unknown[]) {
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined];
  return new Headers(input instanceof Request ? input.headers : init?.headers);
}

describe("requests sent with the axios fetch adapter", () => {
  let confirmRoleProfile: typeof import("@/features/role-profile/api/confirmation").confirmRoleProfile;
  let completeRecordingUploadOnExit: typeof import("@/features/interview/recording/recording-api").completeRecordingUploadOnExit;

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://api.test");
    ({ confirmRoleProfile } =
      await import("@/features/role-profile/api/confirmation"));
    ({ completeRecordingUploadOnExit } =
      await import("@/features/interview/recording/recording-api"));
  });

  afterEach(() => vi.unstubAllGlobals());

  function stubFetch() {
    const fetchMock = vi.fn(
      async () =>
        new Response("{}", {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("does not send User-Agent when confirming a role profile", async () => {
    const fetchMock = stubFetch();
    await confirmRoleProfile("profile-1", () => undefined).catch(
      () => undefined,
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    const headers = sentHeaders(fetchMock.mock.calls[0]);
    expect(headers.has("user-agent")).toBe(false);
    expect(headers.get("accept")).toBe("text/event-stream");
  });

  it("does not send User-Agent when completing a recording on page exit", async () => {
    const fetchMock = stubFetch();
    completeRecordingUploadOnExit("interview-1");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(sentHeaders(fetchMock.mock.calls[0]).has("user-agent")).toBe(false);
  });
});

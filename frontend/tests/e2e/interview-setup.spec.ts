import { mockLiveServer } from "./fixtures/live-interview";
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  createSetupMock,
  type SetupMock,
} from "./fixtures/interview-setup-api";

// KAN-51: setup ends in exactly one real operation, a start or a resume, then the room URL. Every
// API call is mocked here; nothing reaches a real wallet.
test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--enable-unsafe-swiftshader",
    ],
  },
  permissions: ["microphone"],
});

const candidate = {
  id: "11111111-1111-4111-8111-111111111111",
  full_name: "Cam Candidate",
  email: "cam@example.com",
  image: null,
  role: "candidate",
  email_verified: true,
  is_locked: false,
  onboarding_role_selected: true,
  onboarding_completed: true,
};
// The Go API's CORS answer for the page's own origin. The start sends Idempotency-Key, so the
// preflight must allow it, as the API's default cors.allow_headers does.
const corsHeaders = (route: Route) => ({
  "access-control-allow-origin":
    route.request().headers().origin ?? "http://127.0.0.1:3100",
  "access-control-allow-credentials": "true",
  "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
  "access-control-allow-headers": "Content-Type, Idempotency-Key",
});

const profileId = "22222222-2222-4222-8222-000000000001";
const draftId = "22222222-2222-4222-8222-000000000002";
const miaId = "44444444-4444-4444-8444-000000000001";
const avaId = "55555555-5555-4555-8555-000000000001";
const sessionId = "66666666-6666-4666-8666-000000000001";
const applicationId = "77777777-7777-4777-8777-000000000001";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function session(over: Record<string, unknown> = {}) {
  return {
    id: sessionId,
    type: "practice",
    role_profile_id: profileId,
    application_id: null,
    avatar_id: null,
    voice_id: null,
    started_at: new Date(Date.now() - 20 * 60_000).toISOString(),
    completed_at: null,
    evaluation_status: "pending",
    question_count: 8,
    answered_count: 3,
    current_question: { position: 4, content: "Hidden from setup." },
    turns: [],
    ...over,
  };
}

const roleProfile = {
  id: profileId,
  title: "Frontend Engineer – Design System",
  seniorityLevel: "mid",
  requirements: [],
  refinementNote: "",
  rawText: "Build the design system.",
  hasOriginalDocument: false,
  status: "confirmed",
  createdAt: "2026-10-20T08:00:00Z",
};

type Start = { body: unknown; key: string | null; path: string };
type Options = {
  balance?: number;
  unfinished?: boolean;
  start?: (attempt: number) => { status: number; body: unknown };
  application?: Record<string, unknown>;
  /** The saved setup the API starts with; `ready` makes the practice setup complete. */
  setup?: Parameters<typeof createSetupMock>[0]["initial"];
  inactiveVoices?: string[];
  /** Start with a saved, complete setup (both modes). */
  ready?: boolean;
};

const minhVoiceId = "55555555-5555-4555-8555-000000000002";

async function mockApi(page: Page, options: Options = {}) {
  const starts: Start[] = [];
  const setup: SetupMock = createSetupMock({
    profileId,
    applicationId,
    avatars: { [miaId]: "Mia" },
    voices: { [avaId]: "Ava – English", [minhVoiceId]: "Minh – Vietnamese" },
    inactiveVoices: options.inactiveVoices,
    lockedAvatar: ["44444444-4444-4444-8444-0000000000aa", "Acme interviewer"],
    lockedVoice: [avaId, "Ava – English"],
    initial: options.ready
      ? {
          avatar_id: miaId,
          voice_id: avaId,
          environment: "executive-3d",
          saved: true,
          ...options.setup,
        }
      : options.setup,
  });
  const reply = (route: Route, data: unknown, status = 200) =>
    route.fulfill({
      status,
      headers: corsHeaders(route),
      json: status < 300 ? { success: true, data } : data,
    });
  await page.route("http://localhost:8080/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    if (method === "OPTIONS")
      return route.fulfill({ status: 204, headers: corsHeaders(route) });
    if (path === "/auth/me") return reply(route, candidate);
    const saved = setup.handle(path, method, request.postDataJSON());
    if (saved) return reply(route, saved.data, saved.status);
    if (path === "/wallet")
      return reply(route, {
        id: "wallet",
        user_id: candidate.id,
        balance: options.balance ?? 9,
      });
    if (path === "/role-profiles")
      return reply(route, {
        items: [
          {
            id: profileId,
            title: roleProfile.title,
            seniorityLevel: "mid",
            status: "confirmed",
            createdAt: roleProfile.createdAt,
          },
          {
            id: draftId,
            title: "Data Engineer",
            seniorityLevel: null,
            status: "review",
            createdAt: roleProfile.createdAt,
          },
        ],
        pagination: { limit: 20, offset: 0, total: 2 },
      });
    if (path === `/role-profiles/${profileId}`)
      return reply(route, roleProfile);
    if (path === "/inventory/avatars")
      return reply(route, {
        items: [
          {
            id: miaId,
            name: "Mia",
            personality: "Calm and precise; asks about trade-offs.",
            created_at: "2026-10-20T08:00:00Z",
            updated_at: "2026-10-20T08:00:00Z",
          },
        ],
        pagination: { limit: 12, offset: 0, total: 1 },
      });
    if (path === `/inventory/avatars/${miaId}`)
      return reply(route, {
        id: miaId,
        name: "Mia",
        personality: "Calm and precise; asks about trade-offs.",
        created_at: "2026-10-20T08:00:00Z",
        updated_at: "2026-10-20T08:00:00Z",
        model_access: {
          // Answered with 404 below: the portrait falls back, the name still shows.
          url: "http://localhost:8080/models/mia.vrm",
          method: "GET",
          headers: {},
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        },
      });
    if (path === "/voices")
      return reply(route, {
        items: [
          { id: avaId, name: "Ava – English" },
          {
            id: "55555555-5555-4555-8555-000000000002",
            name: "Minh – Vietnamese",
          },
        ],
        pagination: { limit: 100, offset: 0, total: 2 },
      });
    if (path === "/interviews" && method === "GET")
      return reply(route, {
        items: options.unfinished
          ? [
              {
                id: sessionId,
                type: "practice",
                started_at: session().started_at,
                completed_at: null,
                evaluation_status: "pending",
                status: "in_progress",
                score: null,
                role_profile_title: roleProfile.title,
                job_posting_title: null,
                application_id: null,
              },
            ]
          : [],
        total: options.unfinished ? 1 : 0,
        page: 1,
        page_size: 100,
      });
    if (path === `/interviews/${sessionId}` && method === "GET")
      return reply(route, session());
    if (path === `/applications/${applicationId}/interviewer`)
      return reply(route, {
        name: "Acme interviewer",
        voice_name: "Ava – English",
        model_access: {
          url: "http://localhost:8080/models/company.vrm",
          method: "GET",
          headers: {},
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        },
      });
    if (path === `/applications/${applicationId}`)
      return reply(route, {
        id: applicationId,
        job_posting_id: "88888888-8888-4888-8888-000000000001",
        job_posting_title: "Go Backend Engineer",
        status: "interview_eligible",
        reject_reason: null,
        interview_deadline: new Date(Date.now() + 5 * 3_600_000).toISOString(),
        can_start_interview: true,
        created_at: "2026-10-27T08:00:00Z",
        interview: null,
        ...options.application,
      });
    if (method === "POST" && path.startsWith("/interviews")) {
      starts.push({
        body: request.postDataJSON() ?? null,
        key: request.headers()["idempotency-key"] ?? null,
        path,
      });
      const result = options.start?.(starts.length) ?? {
        status: 201,
        body: session({ answered_count: 0 }),
      };
      return reply(route, result.body, result.status);
    }
    return reply(
      route,
      { success: false, error: { code: "NOT_FOUND", message: "unmocked" } },
      404,
    );
  });
  return { starts, setup };
}

async function testMicrophone(page: Page) {
  await page
    .getByRole("button", { name: "Test microphone", exact: true })
    .click();
  await expect(
    page.getByText("Microphone ready", { exact: true }),
  ).toBeVisible();
}

test("interview hub starts setup with the selected profile", async ({
  page,
}) => {
  const { starts } = await mockApi(page);
  await page.goto("/interviews");

  const shortcuts = page.getByRole("region", { name: "Quick start" });
  await expect(shortcuts.getByText("Data Engineer")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "New interview" }),
  ).toHaveAttribute("href", "/interviews/new/setup");
  await shortcuts
    .getByRole("link", { name: `Start interview: ${roleProfile.title}` })
    .click();

  await expect(page).toHaveURL(
    `/interviews/new/interviewer?roleProfileId=${profileId}`,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Choose your interviewer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("radiogroup", { name: "Confirmed Role Profiles" }),
  ).toHaveCount(0);
  expect(starts).toHaveLength(0);
});

test("interview hub offers resume for an in-progress practice session", async ({
  page,
}) => {
  await mockApi(page, { unfinished: true });
  await page.goto("/interviews");

  const unfinished = page.getByRole("region", {
    name: "Continue where you left off",
  });
  await expect(
    unfinished.getByRole("link", {
      name: `Resume interview: ${roleProfile.title}`,
    }),
  ).toHaveAttribute(
    "href",
    `/interviews/new/preflight?roleProfileId=${profileId}`,
  );
  await expect(
    page.getByRole("region", { name: "Recent practice" }),
  ).not.toContainText(roleProfile.title);
  await expect(
    page.getByRole("region", { name: "Quick start" }),
  ).not.toContainText(roleProfile.title);
});

test("practice: choose a Role Profile, an avatar and a voice, check the microphone, then start", async ({
  page,
}) => {
  const { starts, setup } = await mockApi(page);
  await page.goto("/interviews/new/setup");

  const profiles = page.getByRole("radiogroup", {
    name: "Confirmed Role Profiles",
  });
  await expect(profiles.getByRole("radio")).toHaveCount(1);
  await expect(page.getByText("Data Engineer")).toHaveCount(0);
  await page.getByRole("radio", { name: /frontend engineer/i }).click();
  await expect(page).toHaveURL(new RegExp(`roleProfileId=${profileId}`));
  await page.getByRole("link", { name: /continue to interviewer/i }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Choose your interviewer" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: /mia/i })).not.toBeChecked();
  await page.getByRole("radio", { name: /mia/i }).click();
  await page.getByRole("tab", { name: /Voice/ }).click();
  await page.getByRole("radio", { name: "Ava – English" }).click();
  await page.getByRole("tab", { name: /Room/ }).click();
  await page
    .getByRole("radio", { name: "Executive Prestige (3D room)" })
    .click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /continue to preflight/i }).click();

  await expect(page).toHaveURL(
    `/interviews/new/preflight?roleProfileId=${profileId}&avatarId=${miaId}&voiceId=${avaId}`,
  );
  const summary = page.getByRole("group", { name: "Your interview" });
  await expect(summary).toContainText(roleProfile.title);
  await expect(summary).toContainText("Mia");
  await expect(summary).toContainText("Ava – English");
  await expect(summary).toContainText("Executive Prestige");
  expect(setup.puts.at(-1)).toEqual({
    avatar_id: miaId,
    voice_id: avaId,
    environment: "executive-3d",
  });
  await expect(page.getByText("5 coins")).toBeVisible();
  const start = page.getByRole("button", { name: "Start interview" });
  await expect(start).toBeDisabled();
  await expect(
    page.getByText("Turn on your microphone to start."),
  ).toBeVisible();

  await testMicrophone(page);
  await expect(start).toBeEnabled();
  // The microphone is allowed, so muting or stopping the check does not take Start away: the room
  // opens its own capture.
  await page.getByRole("button", { name: "Mute microphone" }).click();
  await expect(start).toBeEnabled();
  await page.getByRole("button", { name: "Unmute microphone" }).click();
  await expect(start).toBeEnabled();
  await page.getByRole("button", { name: "Stop microphone check" }).click();
  await expect(start).toBeEnabled();
  await start.click();

  await expect(page).toHaveURL(`/interviews/${sessionId}/room`);
  expect(starts).toHaveLength(1);
  expect(starts[0].path).toBe("/interviews");
  expect(starts[0].body).toEqual({
    type: "practice",
    role_profile_id: profileId,
    avatar_id: miaId,
    voice_id: avaId,
  });
  expect(starts[0].key).toMatch(uuidPattern);
});

// The browser records from the (fake) microphone for real; only the speech service is answered by a mock.
async function mockSpeechCheck(page: Page, data: unknown) {
  const checks: { type: string | undefined; size: number }[] = [];
  await page.route(
    "http://localhost:8080/interviews/speech-check",
    async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: corsHeaders(route) });
      checks.push({
        type: request.headers()["content-type"],
        size: request.postDataBuffer()?.length ?? 0,
      });
      return route.fulfill({
        status: 200,
        headers: { ...corsHeaders(route), "content-type": "application/json" },
        body: JSON.stringify({ success: true, data }),
      });
    },
  );
  return checks;
}

test("practice: the speech test records a few seconds, sends them to the speech check and shows the words heard", async ({
  page,
}) => {
  await mockApi(page, { ready: true });
  const checks = await mockSpeechCheck(page, {
    status: "ok",
    text: "hello from the speech test",
  });
  await page.goto(
    `/interviews/new/preflight?roleProfileId=${profileId}&avatarId=${miaId}&voiceId=${avaId}`,
  );
  await expect(page.getByRole("button", { name: "Test speech" })).toHaveCount(
    0,
  );
  await testMicrophone(page);
  await page.getByRole("button", { name: "Test speech", exact: true }).click();
  await expect(page.getByRole("button", { name: "Listening…" })).toBeVisible();
  await expect(
    page.getByText("We heard: “hello from the speech test”"),
  ).toBeVisible({ timeout: 10_000 });
  expect(checks).toHaveLength(1);
  expect(checks[0].type).toMatch(/^audio\//);
  expect(checks[0].size).toBeGreaterThan(0);
  await expect(
    page.getByRole("button", { name: "Start interview" }),
  ).toBeEnabled();
});

test("practice: a speech service that is down is explained and does not block Start", async ({
  page,
}) => {
  await mockApi(page, { ready: true });
  await mockSpeechCheck(page, { status: "unavailable" });
  await page.goto(
    `/interviews/new/preflight?roleProfileId=${profileId}&avatarId=${miaId}&voiceId=${avaId}`,
  );
  await testMicrophone(page);
  await page.getByRole("button", { name: "Test speech", exact: true }).click();
  await expect(page.getByText(/You can still start/)).toBeVisible({
    timeout: 10_000,
  });
  await expect(
    page.getByRole("button", { name: "Test speech again" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Start interview" }),
  ).toBeEnabled();
});

test("practice: an unfinished interview resumes for free through the resume endpoint", async ({
  page,
}) => {
  const { starts } = await mockApi(page, {
    unfinished: true,
    start: () => ({ status: 200, body: session() }),
  });
  await page.goto(`/interviews/new/setup?roleProfileId=${profileId}`);
  await expect(
    page.getByText("Unfinished interview", { exact: true }),
  ).toBeVisible();
  const callout = page.getByRole("region", { name: "Unfinished interview" });
  await expect(callout).toContainText("3 of 8");
  await expect(callout).toContainText("Resuming is free");
  await callout.getByRole("link", { name: /resume interview/i }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Resume your interview" }),
  ).toBeVisible();
  await expect(page.getByText("No coins are charged to resume.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /start interview/i }),
  ).toHaveCount(0);
  await expect(page.getByText(/charged once/)).toHaveCount(0);
  await testMicrophone(page);
  await page.getByRole("button", { name: "Resume interview" }).click();

  await expect(page).toHaveURL(`/interviews/${sessionId}/room`);
  expect(starts.map((start) => start.path)).toEqual([
    `/interviews/${sessionId}/resume`,
  ]);
});

test("practice: a refused balance offers Add coins, and an unknown outcome retries with the same key", async ({
  page,
}) => {
  const { starts } = await mockApi(page, {
    ready: true,
    start: (attempt) =>
      attempt === 1
        ? { status: 502, body: { error: "Upstream service unavailable" } }
        : {
            status: 422,
            body: {
              success: false,
              error: {
                code: "INSUFFICIENT_BALANCE",
                message: "insufficient balance",
              },
            },
          },
  });
  await page.goto(`/interviews/new/preflight?roleProfileId=${profileId}`);
  await testMicrophone(page);
  const start = page.getByRole("button", { name: "Start interview" });
  await start.click();
  const alert = page.getByRole("alert").filter({ hasText: /\w/ });
  await expect(alert).toContainText("You won't be charged twice.");
  await start.click();
  await expect(alert).toContainText("You need 5 coins");
  expect(starts).toHaveLength(2);
  expect(starts[1].key).toBe(starts[0].key);

  await page
    .getByRole("alert")
    .getByRole("button", { name: "Add coins" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("recruitment: start from the Application with the company's interviewer, for free", async ({
  page,
}) => {
  const { starts, setup } = await mockApi(page, {
    start: (attempt) =>
      attempt === 1
        ? {
            status: 409,
            body: {
              success: false,
              error: { code: "INTERVIEW_CAPACITY_FULL", message: "full" },
            },
          }
        : {
            status: 201,
            body: session({
              type: "recruitment",
              role_profile_id: null,
              application_id: applicationId,
              answered_count: 0,
            }),
          },
  });
  await page.goto(`/applications/${applicationId}`);
  await page.getByRole("link", { name: "Start interview" }).click();

  await expect(page).toHaveURL(
    `/interviews/new/preflight?applicationId=${applicationId}`,
  );
  await expect(
    page.getByRole("navigation", { name: "Interview creation steps" }),
  ).toHaveCount(0);
  await expect(page.getByText("Acme interviewer")).toBeVisible();
  await expect(
    page.getByText("Free for you. The company covers this interview."),
  ).toBeVisible();
  await expect(page.getByText("Voice: Ava – English")).toBeVisible();
  await expect(
    page.getByText(/A 2D interviewer remains available/),
  ).toBeVisible();
  const panel = page.getByRole("region", { name: "Start your interview" });
  await expect(panel.getByText(/coins/)).toHaveCount(0);
  await testMicrophone(page);
  const start = page.getByRole("button", { name: "Start interview" });
  // The company locked the interviewer; the Candidate only chooses the room.
  await expect(
    page.getByText("Choose an interview room.", { exact: true }),
  ).toBeVisible();
  await expect(start).toBeDisabled();
  await page
    .getByRole("radio", { name: "Executive Prestige (3D room)" })
    .click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(setup.puts).toEqual([{ environment: "executive-3d" }]);
  // The interview is recorded: Start waits for the camera, next to the disclosure.
  await expect(start).toBeDisabled();
  await expect(
    page.getByText("Turn on your camera to start. This interview is recorded."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "This interview is recorded" }),
  ).toBeVisible();
  await expect(
    page.getByText("It is deleted 90 days after the hiring decision.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Test camera" }).click();
  await expect(page.getByText("Your camera is ready.")).toBeVisible();
  await expect(page.getByLabel("Camera preview")).toBeVisible();
  // Start also waits for all three consent boxes.
  for (const name of [
    /I consent to this interview being recorded/,
    /I understand that the interviewer is AI/,
    /I understand that AI may analyze the recording/,
  ]) {
    await expect(start).toBeDisabled();
    await page.getByRole("checkbox", { name }).check();
  }
  await start.click();
  // Next.js announces the page title in an alert of its own.
  await expect(page.locator("[data-slot=alert]")).toContainText(
    "All interview slots for this posting are taken.",
  );
  await expect(
    page.getByRole("link", { name: "Back to application" }).first(),
  ).toBeVisible();

  await start.click();
  await expect(page).toHaveURL(`/interviews/${sessionId}/room`);
  for (const attempt of starts)
    expect(attempt.body).toEqual({
      type: "recruitment",
      application_id: applicationId,
    });
});

test("vi: the setup steps speak Vietnamese and keep stored names as they are", async ({
  page,
}) => {
  await page
    .context()
    .addCookies([
      { name: "NEXT_LOCALE", value: "vi", url: "http://127.0.0.1:3100" },
    ]);
  await mockApi(page, { ready: true });
  await page.goto("/interviews/new/setup");

  await expect(
    page.getByRole("heading", { level: 1, name: "Chọn hồ sơ vị trí" }),
  ).toBeVisible();
  const profiles = page.getByRole("radiogroup", {
    name: "Các hồ sơ vị trí đã xác nhận",
  });
  await expect(profiles.getByRole("radio")).toHaveCount(1);
  await expect(profiles).toContainText(roleProfile.title);

  await page.goto(
    `/interviews/new/interviewer?roleProfileId=${profileId}&avatarId=${miaId}`,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Chọn người phỏng vấn" }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: /mia/i })).toBeVisible();
  await page.getByRole("tab", { name: /Phòng/ }).click();
  await expect(
    page.getByRole("group", { name: "Phòng phỏng vấn" }),
  ).toBeVisible();

  await page.goto(
    `/interviews/new/preflight?roleProfileId=${profileId}&avatarId=${miaId}&voiceId=${avaId}`,
  );
  const summary = page.getByRole("group", { name: "Cuộc phỏng vấn của bạn" });
  await expect(summary).toContainText(roleProfile.title);
  await expect(summary).toContainText("Ava – English");
  const start = page.getByRole("button", {
    name: "Bắt đầu phỏng vấn",
  });
  await expect(start).toBeDisabled();
  await expect(page.getByText("Hãy bật micro để bắt đầu.")).toBeVisible();
  await page
    .getByRole("button", { name: "Kiểm tra micro", exact: true })
    .click();
  await expect(
    page.getByText("Micro đã sẵn sàng", { exact: true }),
  ).toBeVisible();
  await expect(start).toBeEnabled();
});

test("practice: a saved setup is restored after a reload, and a blocker is explained with a link to its step", async ({
  page,
}) => {
  const { starts } = await mockApi(page, {
    ready: true,
    inactiveVoices: [avaId],
  });
  await page.goto(`/interviews/new/interviewer?roleProfileId=${profileId}`);
  // Nothing in the URL: everything comes back from the saved setup.
  await expect(page.getByRole("radio", { name: /mia/i })).toBeChecked();
  await expect(page.getByRole("tab", { name: /Voice/ })).toContainText(
    "Ava – English",
  );
  await page.getByRole("tab", { name: /Room/ }).click();
  await expect(
    page.getByRole("radio", { name: "Executive Prestige (3D room)" }),
  ).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: /mia/i })).toBeChecked();
  await page.getByRole("tab", { name: /Room/ }).click();
  await expect(
    page.getByRole("radio", { name: "Executive Prestige (3D room)" }),
  ).toBeChecked();

  await page.getByRole("button", { name: /continue to preflight/i }).click();
  const blockers = page.getByRole("region", { name: "Before you can start" });
  await expect(blockers).toContainText(
    "Your chosen voice is no longer available. Choose another.",
  );
  await testMicrophone(page);
  await expect(
    page.getByRole("button", { name: "Start interview" }),
  ).toBeDisabled();
  await expect(page.getByText("Finish your setup to start.")).toBeVisible();
  await blockers.getByRole("link", { name: "Fix in setup" }).click();
  await expect(page).toHaveURL(/\/interviews\/new\/interviewer.*#setup-voice/);
  // The link opens the Voice tab on its own.
  await expect(page.getByRole("tab", { name: /Voice/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("radio", { name: "Minh – Vietnamese" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(starts).toEqual([]);
});

test("practice: a start the saved setup refuses explains why and lists what to fix", async ({
  page,
}) => {
  // The voice is switched off after the page loaded: only the start finds out.
  const inactiveVoices: string[] = [];
  const { starts } = await mockApi(page, {
    ready: true,
    inactiveVoices,
    start: () => {
      inactiveVoices.push(avaId);
      return {
        status: 409,
        body: {
          success: false,
          error: {
            code: "SETUP_NOT_READY",
            message: "setup is not ready",
            details: {
              blockers: [{ code: "voice_unavailable", field: "voice" }],
            },
          },
        },
      };
    },
  });
  await page.goto(`/interviews/new/preflight?roleProfileId=${profileId}`);
  await testMicrophone(page);
  const start = page.getByRole("button", { name: "Start interview" });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "setup isn't ready" }),
  ).toBeVisible();
  const blockers = page.getByRole("region", { name: "Before you can start" });
  await expect(blockers).toContainText(
    "Your chosen voice is no longer available. Choose another.",
  );
  await expect(start).toBeDisabled();
  expect(starts).toHaveLength(1);
  await blockers.getByRole("link", { name: "Fix in setup" }).click();
  await expect(page).toHaveURL(/\/interviews\/new\/interviewer.*#setup-voice/);
});

test("setup steps fit a 390 px phone without sideways scrolling", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  for (const [name, url] of [
    ["setup", `/interviews/new/setup?roleProfileId=${profileId}`],
    [
      "interviewer",
      `/interviews/new/interviewer?roleProfileId=${profileId}&avatarId=${miaId}`,
    ],
    [
      "preflight",
      `/interviews/new/preflight?roleProfileId=${profileId}&avatarId=${miaId}&voiceId=${avaId}`,
    ],
    ["recruitment", `/interviews/new/preflight?applicationId=${applicationId}`],
  ] as const) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, name).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: testInfo.outputPath(`${name}-390.png`),
      fullPage: true,
    });
  }
});

test("recruitment: expired application shows the deadline and blocker without interview access", async ({
  page,
}) => {
  const { starts } = await mockApi(page, {
    application: {
      status: "rejected",
      can_start_interview: false,
      blocker: "deadline_expired",
      interview_deadline: new Date(Date.now() - 60_000).toISOString(),
    },
  });
  const interviewerReads: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/interviewer"))
      interviewerReads.push(request.url());
  });
  await page.goto(`/interviews/new/preflight?applicationId=${applicationId}`);
  await expect(
    page.getByText(
      "The interview deadline has passed. This application is rejected.",
    ),
  ).toBeVisible();
  await expect(page.getByText("Time left", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start interview", exact: true }),
  ).toHaveCount(0);
  expect(interviewerReads).toEqual([]);
  expect(starts).toEqual([]);
});

test.describe("Executive Prestige entrance", () => {
  test("a fresh interview waits for Skip before greeting, ready and the first answer", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const get = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = function (key: number) {
        return key === 0x9246
          ? "ANGLE (Test, Hardware GPU)"
          : get.call(this, key);
      };
    });
    await mockApi(page, { ready: true });
    await page.route(`http://localhost:8080/interviews/${sessionId}`, (route) =>
      route.fulfill({
        headers: corsHeaders(route),
        json: {
          success: true,
          data: session({ avatar_id: miaId, answered_count: 0 }),
        },
      }),
    );
    // Hold the model so this path also verifies Skip while assets are still loading.
    await page.route("http://localhost:8080/models/mia.vrm", () => {});
    const server = await mockLiveServer(page, {
      sessionId,
      greeting: "Welcome, Cam.",
      questions: [{ text: "What did you build?" }],
    });
    await page.goto(`/interviews/new/preflight?roleProfileId=${profileId}`);
    await testMicrophone(page);
    await page.getByRole("button", { name: /start interview/i }).click();
    const skip = page.getByRole("button", { name: "Skip intro" });
    await expect(skip).toBeVisible();
    const loading = page.getByRole("status", {
      name: "Preparing your interview room…",
    });
    await expect(loading).toBeVisible();
    await expect(page.locator("#room-transcript")).toHaveAttribute("inert", "");
    await expect(
      page.getByRole("complementary", { name: "Your camera" }),
    ).toHaveCSS("opacity", "0");
    expect(server.connections).toBe(0);
    await expect(
      page.getByRole("timer", { name: "Time left to answer" }),
    ).toHaveCount(0);
    await skip.click();
    await expect(loading).toHaveCount(0);
    await expect(page.getByText("Welcome, Cam.").first()).toBeVisible();
    await page.getByRole("button", { name: "I'm ready" }).click();
    await expect(page.getByText("Your turn to answer")).toBeVisible();
    await page.getByRole("button", { name: "Type instead" }).click();
    await page.getByLabel("Your answer").fill("I built a dashboard.");
    await page.getByRole("button", { name: "Send answer" }).click();
    await expect.poll(() => server.completed).toBe(true);
    expect(server.connections).toBe(1);
    expect(server.frames.flat().filter((f) => f.type === "ready")).toHaveLength(
      1,
    );
  });
});

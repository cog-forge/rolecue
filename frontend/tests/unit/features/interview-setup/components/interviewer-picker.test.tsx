import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  avaVoiceId as ava,
  ducId as duc,
  envelope,
  miaId as mia,
  practiceView,
  profileId,
} from "../saved-setup-fixtures";
import { InterviewerPicker } from "@/features/interview-setup/components/interviewer-picker";

// Panels swap without an exit animation, so a test sees one panel at a time.
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => true,
}));

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  push: vi.fn(),
  user: {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Cam Candidate",
    email: "cam@example.com",
    role: "candidate" as const,
    email_verified: true,
    is_locked: false,
    image: null,
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiClient: { get: mocks.get, put: mocks.put },
}));
vi.mock("@/features/auth/components/session-gate", () => ({
  useSessionUser: () => mocks.user,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

const retired = "55555555-5555-4555-8555-000000000009";

const avatar = (id: string, name: string) => ({
  id,
  name,
  personality: "Calm and precise; asks for trade-offs.",
  created_at: "2026-10-20T08:00:00Z",
  updated_at: "2026-10-20T08:00:00Z",
});

type TestVoice = {
  id: string;
  name: string;
  locale?: string | null;
  gender?: string | null;
};

function api({
  avatars = [avatar(mia, "Mia"), avatar(duc, "Đức")],
  saved = practiceView(),
  voices = [{ id: ava, name: "Ava - English" }],
  avatarTotal,
}: {
  avatarTotal?: number;
  avatars?: ReturnType<typeof avatar>[];
  saved?: ReturnType<typeof practiceView>;
  voices?: TestVoice[];
} = {}) {
  mocks.get.mockImplementation((url: string) => {
    if (url === "/inventory/avatars")
      return Promise.resolve({
        data: {
          success: true,
          data: {
            items: avatars,
            pagination: {
              limit: 12,
              offset: 0,
              total: avatarTotal ?? avatars.length,
            },
          },
        },
      });
    if (url === "/voices")
      return Promise.resolve({
        data: {
          success: true,
          data: {
            items: voices,
            pagination: { limit: 100, offset: 0, total: voices.length },
          },
        },
      });
    if (url === "/interviews")
      return Promise.resolve({
        data: {
          success: true,
          data: { items: [], total: 0, page: 1, page_size: 100 },
        },
      });
    if (url === `/interview-setups/practice/${profileId}`)
      return Promise.resolve(envelope(saved));
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
  // The API answers a save with the revalidated view of what it stored.
  mocks.put.mockImplementation((_url: string, body: Record<string, string>) =>
    Promise.resolve(
      envelope(
        practiceView({
          saved: true,
          avatar: body.avatar_id ? { id: body.avatar_id, name: "Mia" } : null,
          voice: body.voice_id
            ? { id: body.voice_id, name: "Ava - English" }
            : null,
          environment: body.environment,
        }),
      ),
    ),
  );
}

function renderPicker(props: Parameters<typeof InterviewerPicker>[0]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithIntl(
    <QueryClientProvider client={client}>
      <InterviewerPicker {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.put.mockReset();
  mocks.push.mockReset();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    },
  );
});

const putPath = `/interview-setups/practice/${profileId}`;

// The setup is one tab at a time; this opens the one a test needs.
// Radix tabs open on mouse down, not on click.
function openTab(name: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }));
}

it("pre-fills avatar, voice and room from the saved setup", async () => {
  api({
    saved: practiceView({
      saved: true,
      avatar: { id: duc, name: "Đức" },
      voice: { id: ava, name: "Ava - English" },
      environment: "executive-3d",
    }),
  });
  renderPicker({ roleProfileId: profileId });
  expect(await screen.findByRole("radio", { name: /đức/i })).toBeChecked();
  // Each tab names what is chosen in it.
  expect(screen.getByRole("tab", { name: /Voice/ })).toHaveTextContent(
    "Ava - English",
  );
  expect(screen.getByRole("tab", { name: /Room/ })).toHaveTextContent(
    "Executive Prestige",
  );
  openTab(/Voice/);
  expect(
    await screen.findByRole("radio", { name: "Ava - English" }),
  ).toBeChecked();
  openTab(/Room/);
  expect(
    await screen.findByRole("radio", { name: "Executive Prestige (3D room)" }),
  ).toBeChecked();
});

it("lets the saved setup win over the URL once it exists", async () => {
  api({
    saved: practiceView({
      saved: true,
      avatar: { id: mia, name: "Mia" },
      voice: null,
      environment: "executive-3d",
    }),
  });
  renderPicker({ roleProfileId: profileId, avatarId: duc, voiceId: ava });
  expect(await screen.findByRole("radio", { name: /mia/i })).toBeChecked();
  expect(screen.getByRole("radio", { name: /đức/i })).not.toBeChecked();
  expect(screen.getByRole("tab", { name: /Voice/ })).toHaveTextContent(
    "Not chosen yet",
  );
  openTab(/Voice/);
  expect(
    await screen.findByRole("radio", { name: "Ava - English" }),
  ).not.toBeChecked();
});

it("seeds a never-saved setup from the URL", async () => {
  api();
  renderPicker({ roleProfileId: profileId, avatarId: duc, voiceId: ava });
  expect(await screen.findByRole("radio", { name: /đức/i })).toBeChecked();
  openTab(/Voice/);
  expect(
    await screen.findByRole("radio", { name: "Ava - English" }),
  ).toBeChecked();
});

it("saves the full replace body on every choice", async () => {
  api();
  renderPicker({ roleProfileId: profileId });
  fireEvent.click(await screen.findByRole("radio", { name: /mia/i }));
  await waitFor(() =>
    expect(mocks.put).toHaveBeenLastCalledWith(putPath, {
      avatar_id: mia,
      voice_id: null,
      environment: null,
    }),
  );
  openTab(/Room/);
  fireEvent.click(
    await screen.findByRole("radio", { name: "Executive Prestige (3D room)" }),
  );
  await waitFor(() =>
    expect(mocks.put).toHaveBeenLastCalledWith(putPath, {
      avatar_id: mia,
      voice_id: null,
      environment: "executive-3d",
    }),
  );
  expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  const interviewerTab = screen.getByRole("tab", { name: /Interviewer/ });
  expect(interviewerTab.querySelector(".text-tone-mint")).not.toBeNull();
});

it("saves, then carries the choices to the preflight", async () => {
  api();
  renderPicker({ roleProfileId: profileId });
  fireEvent.click(await screen.findByRole("radio", { name: /đức/i }));
  openTab(/Voice/);
  fireEvent.click(await screen.findByRole("radio", { name: "Ava - English" }));
  openTab(/Room/);
  fireEvent.click(
    await screen.findByRole("radio", { name: "Executive Prestige (3D room)" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: /continue to preflight/i }),
  );
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith(
      `/interviews/new/preflight?roleProfileId=${profileId}&avatarId=${duc}&voiceId=${ava}`,
    ),
  );
  expect(mocks.put).toHaveBeenLastCalledWith(putPath, {
    avatar_id: duc,
    voice_id: ava,
    environment: "executive-3d",
  });
});

it("shows a failed save with a retry and stays on the step", async () => {
  api();
  renderPicker({ roleProfileId: profileId });
  mocks.put.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(await screen.findByRole("radio", { name: /mia/i }));
  expect(
    await screen.findByText("We couldn't save your choices."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(
      screen.queryByText("We couldn't save your choices."),
    ).not.toBeInTheDocument(),
  );
  expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  const interviewerTab = screen.getByRole("tab", { name: /Interviewer/ });
  expect(interviewerTab.querySelector(".text-tone-mint")).not.toBeNull();
  expect(mocks.put).toHaveBeenCalledTimes(2);
});

it("does not continue while the save fails", async () => {
  api({
    saved: practiceView({
      saved: true,
      avatar: { id: mia, name: "Mia" },
      voice: { id: ava, name: "Ava - English" },
      environment: "executive-3d",
    }),
  });
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  mocks.put.mockRejectedValue(new Error("offline"));
  fireEvent.click(
    screen.getByRole("button", { name: /continue to preflight/i }),
  );
  expect(
    await screen.findByText("We couldn't save your choices."),
  ).toBeInTheDocument();
  expect(mocks.push).not.toHaveBeenCalled();
});

it("drops an avatar or voice that is gone instead of saving it", async () => {
  api({
    avatars: [avatar(mia, "Mia")],
    saved: practiceView({
      saved: true,
      avatar: { id: duc, name: "Đức" },
      voice: { id: retired, name: "Old" },
      environment: "executive-3d",
    }),
  });
  renderPicker({ roleProfileId: profileId });
  expect(
    await screen.findByText(
      /the avatar you chose is no longer in your inventory/i,
    ),
  ).toBeInTheDocument();
  openTab(/Voice/);
  expect(
    await screen.findByText(/the voice you chose is no longer available/i),
  ).toBeInTheDocument();
  // Gone avatar and voice count as missing, so Continue stays disabled.
  expect(
    screen.getByRole("button", { name: /continue to preflight/i }),
  ).toBeDisabled();
  openTab(/Room/);
  fireEvent.click(
    await screen.findByRole("radio", { name: "Silicon Valley (3D room)" }),
  );
  await waitFor(() =>
    expect(mocks.put).toHaveBeenCalledWith(putPath, {
      avatar_id: null,
      voice_id: null,
      environment: "silicon-valley-3d",
    }),
  );
});

it("drops an avatar the API reports unavailable even when the inventory has several pages", async () => {
  api({
    avatars: [avatar(mia, "Mia")],
    avatarTotal: 30,
    saved: practiceView({
      saved: true,
      avatar: { id: duc, name: "Đức" },
      voice: { id: ava, name: "Ava - English" },
      environment: null,
      blockers: [
        { code: "avatar_unavailable", field: "avatar" },
        { code: "environment_required", field: "environment" },
      ],
    }),
  });
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  openTab(/Room/);
  fireEvent.click(
    await screen.findByRole("radio", { name: "Executive Prestige (3D room)" }),
  );
  await waitFor(() =>
    expect(mocks.put).toHaveBeenLastCalledWith(putPath, {
      avatar_id: null,
      voice_id: ava,
      environment: "executive-3d",
    }),
  );
});

it("shows one tab at a time and moves between them", async () => {
  api();
  renderPicker({ roleProfileId: profileId });
  expect(
    await screen.findByRole("radio", { name: /mia/i }),
  ).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /Interviewer/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(
    screen.queryByRole("radio", { name: "Ava - English" }),
  ).not.toBeInTheDocument();
  openTab(/Voice/);
  expect(
    await screen.findByRole("radio", { name: "Ava - English" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /mia/i })).not.toBeInTheDocument();
  expect(screen.getByRole("tabpanel")).toHaveAttribute(
    "aria-labelledby",
    screen.getByRole("tab", { name: /Voice/ }).id,
  );
});

it("opens the tab an anchor link points at", async () => {
  api();
  window.location.hash = "#setup-voice";
  try {
    renderPicker({ roleProfileId: profileId });
    expect(
      await screen.findByRole("radio", { name: "Ava - English" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Voice/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  } finally {
    window.location.hash = "";
  }
});

it("narrows the voices by name, language and gender and saves the pick", async () => {
  api({
    voices: [
      { id: ava, name: "Ava", locale: "en-US", gender: "Female" },
      {
        id: "66666666-6666-4666-8666-000000000002",
        name: "Andrew",
        locale: "en-US",
        gender: "Male",
      },
      {
        id: "66666666-6666-4666-8666-000000000003",
        name: "HoaiMy",
        locale: "vi-VN",
        gender: "Female",
      },
    ],
  });
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  openTab(/Voice/);
  expect(await screen.findByText("3 of 3 voices")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Vietnamese" }));
  expect(screen.getByText("1 of 3 voices")).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Ava" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "All", pressed: false }));
  fireEvent.click(screen.getByRole("button", { name: "Male" }));
  expect(screen.getByText("1 of 3 voices")).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Andrew" })).toBeInTheDocument();

  fireEvent.change(screen.getByRole("searchbox", { name: "Search voices" }), {
    target: { value: "zzz" },
  });
  expect(
    screen.getByText("No voice matches your search or filters."),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Clear search and filters" }),
  );
  fireEvent.click(await screen.findByRole("radio", { name: "HoaiMy" }));
  await waitFor(() =>
    expect(mocks.put).toHaveBeenLastCalledWith(putPath, {
      avatar_id: null,
      voice_id: "66666666-6666-4666-8666-000000000003",
      environment: null,
    }),
  );
});

it("plays a sample without choosing the voice", async () => {
  api();
  const play = vi.fn(() => Promise.resolve());
  vi.stubGlobal(
    "Audio",
    class {
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = play;
      pause = vi.fn();
    },
  );
  URL.createObjectURL = vi.fn(() => "blob:sample");
  URL.revokeObjectURL = vi.fn();
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url: string, ...rest: unknown[]) =>
    url === `/voices/${ava}/preview`
      ? Promise.resolve({ data: new Blob(["x"], { type: "audio/mpeg" }) })
      : base?.(url, ...rest),
  );
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  openTab(/Voice/);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Play a sample of Ava - English",
    }),
  );
  expect(
    await screen.findByRole("button", {
      name: "Stop the sample of Ava - English",
    }),
  ).toBeInTheDocument();
  expect(play).toHaveBeenCalledTimes(1);
  expect(mocks.get).toHaveBeenCalledWith(
    `/voices/${ava}/preview`,
    expect.objectContaining({ responseType: "blob" }),
  );
  expect(mocks.put).not.toHaveBeenCalled();
  expect(
    screen.getByRole("radio", { name: "Ava - English" }),
  ).not.toBeChecked();
});

it("says so when a sample cannot be played", async () => {
  api();
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url: string, ...rest: unknown[]) =>
    url === `/voices/${ava}/preview`
      ? Promise.reject(new Error("503"))
      : base?.(url, ...rest),
  );
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  openTab(/Voice/);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Play a sample of Ava - English",
    }),
  );
  expect(
    await screen.findByRole("button", {
      name: "We couldn't play Ava - English. Try again.",
    }),
  ).toBeInTheDocument();
});

it("invites an empty inventory to the Studio", async () => {
  api({ avatars: [] });
  renderPicker({ roleProfileId: profileId });
  expect(
    await screen.findByText(/you don't have an avatar yet/i),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Create one in Avatar Studio" }),
  ).toHaveAttribute("href", "/avatar-studio/new");
});

it("offers a retry when the saved setup cannot be loaded", async () => {
  api();
  mocks.get.mockImplementation((url: string) =>
    url === putPath
      ? Promise.reject(new Error("down"))
      : Promise.resolve({
          data: {
            success: true,
            data: {
              items: [],
              total: 0,
              page: 1,
              page_size: 100,
              pagination: { limit: 12, offset: 0, total: 0 },
            },
          },
        }),
  );
  renderPicker({ roleProfileId: profileId });
  expect(
    await screen.findByText("We couldn't load your saved setup."),
  ).toBeInTheDocument();
});

it("asks for a Role Profile first when none is chosen", () => {
  api();
  renderPicker({});
  expect(
    screen.getByRole("heading", { name: "Choose your Role Profile first." }),
  ).toBeInTheDocument();
});

it("adds a matching tooltip to the voice preview button and retries voice load errors", async () => {
  api();
  let failVoices = true;
  const base = mocks.get.getMockImplementation();
  mocks.get.mockImplementation((url: string, ...rest: unknown[]) => {
    if (url === "/voices" && failVoices)
      return Promise.reject(new Error("500"));
    return base?.(url, ...rest);
  });
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  openTab(/Voice/);
  expect(
    await screen.findByText("We couldn't load the voices."),
  ).toBeInTheDocument();
  failVoices = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  const preview = await screen.findByRole("button", {
    name: "Play a sample of Ava - English",
  });
  expect(preview).toHaveAttribute("title", "Play a sample of Ava - English");
});

it("disables Continue while saving to prevent double-submit", async () => {
  api({
    saved: practiceView({
      saved: true,
      avatar: { id: mia, name: "Mia" },
      voice: { id: ava, name: "Ava - English" },
      environment: "executive-3d",
    }),
  });
  let settlePut: ((value: unknown) => void) | undefined;
  mocks.put.mockImplementation(
    () =>
      new Promise((resolve) => {
        settlePut = resolve;
      }),
  );
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  const submit = screen.getByRole("button", { name: /continue to preflight/i });
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toBeDisabled());
  settlePut?.(envelope(practiceView({ saved: true })));
  await waitFor(() => expect(mocks.push).toHaveBeenCalledTimes(1));
});

it("blocks continuing until interviewer, voice and room are all chosen and opens the missing tab on click", async () => {
  api({
    saved: practiceView({
      saved: true,
      avatar: { id: mia, name: "Mia" },
      voice: { id: ava, name: "Ava - English" },
      environment: null,
    }),
  });
  renderPicker({ roleProfileId: profileId });
  await screen.findByRole("radio", { name: /mia/i });
  const submit = screen.getByRole("button", { name: /continue to preflight/i });
  expect(submit).toBeDisabled();
  const hint = screen.getByRole("button", {
    name: "Choose a room to continue",
  });
  expect(submit).toHaveAttribute("aria-describedby", hint.id);

  // Submitting the form directly (e.g. pressing Enter) is also blocked.
  fireEvent.submit(submit.closest("form")!);
  expect(mocks.put).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();

  // Clicking the reminder switches to the missing Room tab.
  fireEvent.click(hint);
  expect(screen.getByRole("tab", { name: /Room/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  fireEvent.click(
    await screen.findByRole("radio", { name: "Executive Prestige (3D room)" }),
  );
  await waitFor(() => expect(submit).toBeEnabled());
  expect(
    screen.queryByRole("button", { name: "Choose a room to continue" }),
  ).not.toBeInTheDocument();
});

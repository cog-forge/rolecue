import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import { PreflightCheck } from "@/features/interview-setup/components/preflight-check";
import { installMediaFakes } from "../../interview/audio/media-fakes";

const mocks = vi.hoisted(() => ({
  speech: {
    state: "idle",
    text: null as string | null,
    supported: true,
    start: vi.fn(),
    reset: vi.fn(),
  },
  capabilities: {
    microphone: true,
    camera: true,
    mediaRecorder: true,
    webAudio: true,
    webGL: true,
    online: true,
  },
}));
vi.mock("@/features/interview-setup/lib/use-speech-test", () => ({
  SPEECH_TEST_MS: 4000,
  useSpeechTest: () => mocks.speech,
}));
vi.mock("@/features/interview/audio/browser-capabilities", () => ({
  getBrowserCapabilities: () => mocks.capabilities,
}));

beforeEach(() => {
  installMediaFakes();
  Object.assign(mocks.speech, {
    state: "idle",
    text: null,
    supported: true,
  });
  mocks.speech.start.mockReset();
  Object.assign(mocks.capabilities, {
    microphone: true,
    mediaRecorder: true,
    webGL: true,
    online: true,
  });
});
afterEach(() => vi.unstubAllGlobals());

async function readyMicrophone() {
  renderWithIntl(<PreflightCheck />);
  fireEvent.click(screen.getByRole("button", { name: "Test microphone" }));
  await screen.findByText("Microphone ready");
}

it("runs the speech test by itself once the microphone is live, from one click", async () => {
  renderWithIntl(<PreflightCheck />);
  expect(
    screen.queryByRole("button", { name: "Test again" }),
  ).not.toBeInTheDocument();
  expect(mocks.speech.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Test microphone" }));
  await screen.findByText("Microphone ready");
  expect(mocks.speech.start).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Nothing is saved/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Test again" }));
  expect(mocks.speech.start).toHaveBeenCalledTimes(2);
});

it("does not record again when the microphone is only unmuted", async () => {
  await readyMicrophone();
  fireEvent.click(screen.getByRole("button", { name: "Mute" }));
  fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
  await screen.findByText("Microphone ready");
  expect(mocks.speech.start).toHaveBeenCalledTimes(1);
});

it("shows the words heard", async () => {
  mocks.speech.state = "ok";
  mocks.speech.text = "hello there";
  await readyMicrophone();
  expect(screen.getByText("We heard: “hello there”")).toBeVisible();
  expect(screen.getByRole("button", { name: "We heard you" })).toBeVisible();
});

it("says what happened and offers another try when nothing was heard or the service is down", async () => {
  mocks.speech.state = "no_speech";
  await readyMicrophone();
  expect(screen.getByText(/didn't hear anything/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Test again" }),
  ).toBeEnabled();
});

it("tells the Candidate they can still start when the speech service is unavailable", async () => {
  mocks.speech.state = "unavailable";
  await readyMicrophone();
  expect(screen.getByText(/You can still start/)).toBeVisible();
});

it("shows progress while recording and checking", async () => {
  mocks.speech.state = "listening";
  await readyMicrophone();
  expect(screen.getByText(/say a short sentence/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Listening…" })).toBeVisible();
});

it("asks to unmute first when the microphone is muted", async () => {
  await readyMicrophone();
  fireEvent.click(screen.getByRole("button", { name: "Mute" }));
  expect(
    screen.getByText(/Unmute your microphone before testing/),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Test again" })).toBeDisabled();
});

it("hides the speech test when the browser cannot record", async () => {
  mocks.speech.supported = false;
  await readyMicrophone();
  expect(
    screen.queryByRole("button", { name: "Test again" }),
  ).not.toBeInTheDocument();
});

it("replaces the capability list with a warning only when something required is missing", async () => {
  renderWithIntl(<PreflightCheck />);
  expect(screen.queryByText(/does not support/)).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /browser capabilities/i }),
  ).not.toBeInTheDocument();
});

it("names what the browser lacks", () => {
  mocks.capabilities.mediaRecorder = false;
  mocks.capabilities.webGL = false;
  renderWithIntl(<PreflightCheck />);
  expect(
    screen.getByText(/does not support: mediaRecorder, webGL/),
  ).toBeVisible();
});

it("does not warn about the camera or Web Audio, which answering does not need", () => {
  Object.assign(mocks.capabilities, { camera: false, webAudio: false });
  renderWithIntl(<PreflightCheck />);
  expect(screen.queryByText(/does not support/)).not.toBeInTheDocument();
});

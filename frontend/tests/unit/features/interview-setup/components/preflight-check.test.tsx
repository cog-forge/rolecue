import { StrictMode } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithIntl } from "@tests/helpers/intl";
import { PreflightCheck } from "@/features/interview-setup/components/preflight-check";
import { deferred, installMediaFakes } from "../../interview/audio/media-fakes";

let browser: ReturnType<typeof installMediaFakes>;
beforeEach(() => {
  browser = installMediaFakes();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("does not access media on mount, including Strict Mode; checks real readiness on action", async () => {
  const view = renderWithIntl(
    <StrictMode>
      <PreflightCheck />
    </StrictMode>,
  );
  expect(browser.media.getUserMedia).not.toHaveBeenCalled();
  expect(screen.getByText("Microphone not tested")).toBeVisible();
  expect(
    screen.queryByText(/Input level|Sound detected/),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  await screen.findByText("Microphone ready");
  // The fakes have no Web Audio, so the level cue says so instead of staying silent.
  expect(screen.getByText("Input level unavailable")).toBeVisible();
  expect(browser.media.getUserMedia).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("combobox", { name: "Microphone input" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
  expect(screen.getByText("Microphone muted")).toBeVisible();
  expect(browser.tracks[0].enabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Unmute microphone" }));
  expect(screen.getByText("Microphone ready")).toBeVisible();
  view.unmount();
  expect(browser.tracks[0].readyState).toBe("ended");
});

it("explains permission denial and retries explicitly", async () => {
  browser.media.getUserMedia.mockRejectedValueOnce(
    new DOMException("blocked", "NotAllowedError"),
  );
  renderWithIntl(<PreflightCheck />);
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /browser permission/,
  );
  expect(browser.media.getUserMedia).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry microphone" }));
  await screen.findByText("Microphone ready");
});

it("cancels a permission prompt, disables new requests until it settles, and releases the late stream", async () => {
  const request = deferred<MediaStream>();
  browser.media.getUserMedia.mockReturnValueOnce(request.promise);
  renderWithIntl(<PreflightCheck />);
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Cancel microphone check" }),
  );
  expect(
    screen.getByText(/close or dismiss the browser permission prompt/i),
  ).toBeVisible();
  await act(async () => request.resolve(browser.stream()));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Allow microphone" }),
    ).toBeEnabled(),
  );
  expect(browser.tracks[0].readyState).toBe("ended");
  expect(screen.queryByText("Microphone ready")).not.toBeInTheDocument();
});

it("shows device loss with recovery and no interview start action", async () => {
  renderWithIntl(<PreflightCheck />);
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  await screen.findByText("Microphone ready");
  act(() => browser.tracks[0].end());
  expect(screen.getByRole("alert")).toHaveTextContent(/disconnected/);
  expect(
    screen.getByRole("button", { name: "Retry microphone" }),
  ).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: /start interview/i }),
  ).not.toBeInTheDocument();
  expect(browser.media.getUserMedia).toHaveBeenCalledWith({
    audio: true,
    video: false,
  });
});

it("keeps Start available once the microphone is allowed, even after muting or stopping the check", async () => {
  const onReadinessChange = vi.fn();
  renderWithIntl(<PreflightCheck onReadinessChange={onReadinessChange} />);
  expect(onReadinessChange).toHaveBeenLastCalledWith("not-ready");
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  await screen.findByText("Microphone ready");
  expect(onReadinessChange).toHaveBeenLastCalledWith("ready");
  fireEvent.click(screen.getByRole("button", { name: "Mute microphone" }));
  expect(screen.getByText("Microphone muted")).toBeVisible();
  expect(onReadinessChange).toHaveBeenLastCalledWith("ready");
  fireEvent.click(
    screen.getByRole("button", { name: "Stop microphone check" }),
  );
  expect(screen.getByText("Microphone check stopped")).toBeVisible();
  expect(onReadinessChange).toHaveBeenLastCalledWith("ready");
});

it("does not skip the check because the browser already allowed the microphone in an earlier visit", async () => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: {
      query: vi.fn().mockResolvedValue({
        state: "granted",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    },
  });
  const onReadinessChange = vi.fn();
  renderWithIntl(<PreflightCheck onReadinessChange={onReadinessChange} />);
  await waitFor(() => expect(navigator.permissions.query).toHaveBeenCalled());
  expect(onReadinessChange).toHaveBeenLastCalledWith("not-ready");
  expect(browser.media.getUserMedia).not.toHaveBeenCalled();
  Reflect.deleteProperty(navigator, "permissions");
});

it("still blocks Start when the microphone request is denied", async () => {
  browser.media.getUserMedia.mockRejectedValueOnce(
    new DOMException("blocked", "NotAllowedError"),
  );
  const onReadinessChange = vi.fn();
  renderWithIntl(<PreflightCheck onReadinessChange={onReadinessChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  await screen.findByRole("alert");
  // The readiness callback fires from an effect after the alert renders, so wait for it.
  await waitFor(() =>
    expect(onReadinessChange).toHaveBeenLastCalledWith("error"),
  );
});

it("blocks Start when the browser reports the microphone as denied, even after a test", async () => {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: {
      query: vi.fn().mockResolvedValue({
        state: "denied",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    },
  });
  const onReadinessChange = vi.fn();
  renderWithIntl(<PreflightCheck onReadinessChange={onReadinessChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
  await screen.findByText("Microphone ready");
  fireEvent.click(
    screen.getByRole("button", { name: "Stop microphone check" }),
  );
  await waitFor(() =>
    expect(onReadinessChange).toHaveBeenLastCalledWith("not-ready"),
  );
  Reflect.deleteProperty(navigator, "permissions");
});

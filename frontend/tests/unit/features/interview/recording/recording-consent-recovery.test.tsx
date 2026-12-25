import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { AxiosError, type AxiosResponse } from "axios";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  acceptedConsentVersion,
  CONSENT_VERSION,
  forgetRecordingConsent,
  rememberRecordingConsent,
} from "@/features/interview/recording/recording-consent";
import { createMemoryRecordingStore } from "@/features/interview/recording/recording-buffer";
import {
  createRecordingUploader,
  type UploadApi,
} from "@/features/interview/recording/recording-upload";
import { RecordingUploadPanel } from "@/features/interview/components/room-recording";
import { RoomDock } from "@/features/interview/components/room-controls";
import { TooltipProvider } from "@/components/ui/tooltip";
import { INITIAL_MICROPHONE_SNAPSHOT } from "@/features/interview/audio/microphone-capture";
import { INITIAL_CAMERA_SNAPSHOT } from "@/features/interview/video/camera-capture";
import {
  readRememberedMicrophoneDevice,
  rememberMicrophoneDevice,
} from "@/features/interview/audio/use-microphone";

afterEach(() => {
  forgetRecordingConsent("user-1");
  rememberMicrophoneDevice("default");
  vi.restoreAllMocks();
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("recording consent fallback and recovery (CAN-04)", () => {
  it("falls back to in-memory consent when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    rememberRecordingConsent("user-1");
    expect(acceptedConsentVersion("user-1")).toBe(CONSENT_VERSION);
  });

  it("marks upload failure as consent_required on RECORDING_CONSENT_REQUIRED", async () => {
    const store = createMemoryRecordingStore();
    const buffer = store.open("user-1", "int-1");
    await buffer.append(
      1,
      0,
      "video/webm;codecs=vp8,opus",
      new Blob([new Uint8Array([1, 2, 3, 4])]),
    );
    const api: UploadApi = {
      status: vi.fn(async () => "none" as const),
      grant: vi.fn(async () => {
        throw new AxiosError("consent required", "ERR", undefined, undefined, {
          status: 409,
          data: {
            success: false,
            error: { code: "RECORDING_CONSENT_REQUIRED" },
          },
        } as AxiosResponse);
      }),
      put: vi.fn(),
      complete: vi.fn(),
    };
    const uploader = createRecordingUploader({
      interviewId: "int-1",
      buffer,
      api,
    });
    await uploader.run();
    expect(uploader.getSnapshot()).toMatchObject({
      status: "failed",
      reason: "consent_required",
    });
  });

  it("lets the candidate re-confirm consent and retry upload in the room", () => {
    const onConfirmConsent = vi.fn();
    renderWithIntl(
      <RecordingUploadPanel
        interviewId="int-1"
        upload={{
          status: "failed",
          progress: 0,
          attempt: 1,
          abandoned: false,
          partial: false,
          reason: "consent_required",
        }}
        onRetry={vi.fn()}
        onConfirmConsent={onConfirmConsent}
        onGiveUp={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", {
      name: "Confirm consent and upload",
    });
    expect(button).toBeDisabled();
    // The interview is over, so the boxes do not speak about starting it.
    expect(screen.queryByText(/To start, tick/)).toBeNull();
    for (const box of screen.getAllByRole("checkbox")) {
      expect(button).toBeDisabled();
      fireEvent.click(box);
    }
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onConfirmConsent).toHaveBeenCalledTimes(1);
  });
});

describe("microphone device persistence (CAN-05)", () => {
  it("remembers a selected non-default microphone device across navigation", () => {
    expect(readRememberedMicrophoneDevice()).toBe("default");
    rememberMicrophoneDevice("usb-headset-1");
    expect(readRememberedMicrophoneDevice()).toBe("usb-headset-1");
    rememberMicrophoneDevice("default");
    expect(readRememberedMicrophoneDevice()).toBe("default");
  });
});

describe("localized room media warnings (UXN-03)", () => {
  it("translates microphone and camera error warnings in Vietnamese", () => {
    renderWithIntl(
      <TooltipProvider>
        <RoomDock
          microphone={{
            snapshot: {
              ...INITIAL_MICROPHONE_SNAPSHOT,
              status: "error",
              readiness: "error",
              error: {
                code: "permission-denied",
                message:
                  "Microphone access is not allowed. Check this site's browser permission, your system privacy settings or site policy, then retry.",
              },
            },
            start: vi.fn(),
            acquireTrack: vi.fn(),
            retry: vi.fn(),
            refreshDevices: vi.fn(),
            selectDevice: vi.fn(),
            setMuted: vi.fn(),
            retryAnalysis: vi.fn(),
            stop: vi.fn(),
          }}
          camera={{
            snapshot: {
              ...INITIAL_CAMERA_SNAPSHOT,
              status: "error",
              code: "permission-denied",
              error:
                "Camera permission is blocked. Allow camera access in your browser and try again.",
            },
            start: vi.fn(),
            stop: vi.fn(),
          }}
          transcriptOpen={false}
          onTranscriptToggle={vi.fn()}
          cameraView="conversation"
          onCameraViewChange={vi.fn()}
          sceneReady
          onReset={vi.fn()}
        />
      </TooltipProvider>,
      { locale: "vi" },
    );
    const alert = screen.getByRole("alert");
    expect(alert).not.toHaveTextContent("Microphone access is not allowed");
    expect(alert).not.toHaveTextContent("Camera permission is blocked");
    expect(alert).toHaveTextContent(/micro|micrô/i);
    expect(alert).toHaveTextContent(/camera/i);
  });
});

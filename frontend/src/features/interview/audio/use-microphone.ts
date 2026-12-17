"use client";

import { useEffect, useRef, useState } from "react";
import {
  createMicrophoneCapture,
  INITIAL_MICROPHONE_SNAPSHOT,
  type MicrophoneCapture,
} from "./microphone-capture";

const MIC_DEVICE_STORAGE_KEY = "rolecue:mic-device";

export function rememberMicrophoneDevice(deviceId: string) {
  try {
    if (!deviceId || deviceId === "default") {
      window.sessionStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
    }
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

export function readRememberedMicrophoneDevice(): string {
  try {
    return window.sessionStorage.getItem(MIC_DEVICE_STORAGE_KEY) || "default";
  } catch {
    return "default";
  }
}

/** Each mounted consumer owns its capture. Route changes release it, never transfer it. */
export function useMicrophone() {
  const controller = useRef<MicrophoneCapture | null>(null);
  const [snapshot, setSnapshot] = useState(INITIAL_MICROPHONE_SNAPSHOT);
  useEffect(() => {
    const capture = createMicrophoneCapture();
    controller.current = capture;
    const unsubscribe = capture.subscribe(() =>
      setSnapshot(capture.getSnapshot()),
    );
    const remembered = readRememberedMicrophoneDevice();
    if (remembered !== "default") {
      void capture.selectDevice(remembered);
    }
    return () => {
      unsubscribe();
      capture.dispose();
      controller.current = null;
    };
  }, []);
  return {
    snapshot,
    start: () => controller.current?.start(),
    /** Starts the capture if needed and returns its track, for the recording to clone. */
    acquireTrack: async () => {
      const capture = controller.current;
      await capture?.start();
      const snapshot = capture?.getSnapshot();
      const track = snapshot?.stream?.getAudioTracks()[0];
      if (track) return track;
      throw snapshot?.error ?? { code: "unknown" };
    },
    retry: () => controller.current?.retry(),
    refreshDevices: () => controller.current?.refreshDevices(),
    selectDevice: (id: string) => {
      rememberMicrophoneDevice(id);
      return controller.current?.selectDevice(id);
    },
    setMuted: (muted: boolean) => controller.current?.setMuted(muted),
    retryAnalysis: () => controller.current?.retryAnalysis(),
    stop: () => controller.current?.stop(),
  };
}

import type { BufferedSegment, RecordingBuffer } from "./recording-buffer";
import {
  RECORDING_AUDIO_BITS_PER_SECOND,
  RECORDING_CAPTURE_LIMIT_BYTES,
  RECORDING_TIMESLICE_MS,
  RECORDING_VIDEO_BITS_PER_SECOND,
  RECORDING_VIDEO_CONSTRAINTS,
  pickRecordingMimeType,
} from "./recording-format";

export type RecorderErrorCode =
  | "unsupported"
  | "insecure"
  | "permission-denied"
  | "no-device"
  | "device-unavailable"
  | "device-lost"
  | "failed";
export interface SessionRecorderSnapshot {
  cameraLost?: boolean;
  status: "idle" | "requesting" | "recording" | "stopped" | "error";
  /** The recorded camera and microphone, for the self-view. Owned by the recorder. */
  stream: MediaStream | null;
  error: RecorderErrorCode | null;
  /** Bytes saved for this interview, earlier page loads included. */
  bytes: number;
  /** An earlier page load of this interview left a recording that this one continues. */
  resumed: boolean;
  /** Capture stopped near the upload limit; what was recorded is kept. */
  limitReached: boolean;
  /** Recording has started at least once on this page; it stays true after an interruption. */
  started: boolean;
}
export const INITIAL_RECORDER_SNAPSHOT: SessionRecorderSnapshot = {
  status: "idle",
  stream: null,
  error: null,
  bytes: 0,
  resumed: false,
  limitReached: false,
  started: false,
};

type RecorderPort = Pick<
  MediaRecorder,
  | "mimeType"
  | "state"
  | "ondataavailable"
  | "onstop"
  | "onerror"
  | "start"
  | "stop"
>;
export interface SessionRecorderDeps {
  buffer: RecordingBuffer;
  /**
   * The room microphone's live track, opening it if needed. The recording clones it, so the
   * device the Candidate chose is recorded and no second audio capture is ever open.
   */
  microphoneTrack: () => Promise<MediaStreamTrack>;
  combine?: (tracks: MediaStreamTrack[]) => MediaStream;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createRecorder?: (
    stream: MediaStream,
    options: MediaRecorderOptions,
  ) => RecorderPort;
  isTypeSupported?: (type: string) => boolean;
  secure?: () => boolean;
  now?: () => number;
}

function captureError(error: unknown): RecorderErrorCode {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? error.name
      : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "permission-denied";
    case "NotFoundError":
    case "OverconstrainedError":
      return "no-device";
    case "NotReadableError":
    case "AbortError":
      return "device-unavailable";
    default:
      return "failed";
  }
}

/** The room microphone reports its own error codes; anything else is a DOMException. */
function microphoneError(error: unknown): RecorderErrorCode {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined;
  switch (code) {
    case "permission-denied":
    case "device-unavailable":
    case "device-lost":
    case "no-device":
    case "unsupported":
      return code;
    case "constraints":
      return "no-device";
    default:
      return typeof code === "string" ? "failed" : captureError(error);
  }
}

/**
 * One continuous camera and microphone recording of a recruitment interview. It opens only the
 * camera and records a clone of the room microphone's track. Every slice is saved to the buffer as
 * it arrives; a reload or a change of microphone starts the next segment of the same recording.
 */
export function createSessionRecorder({
  buffer,
  microphoneTrack,
  combine = (tracks) => new MediaStream(tracks),
  getUserMedia = (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  createRecorder = (stream, options) => new MediaRecorder(stream, options),
  isTypeSupported = (type) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type),
  secure = () =>
    window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia),
  now = Date.now,
}: SessionRecorderDeps) {
  let snapshot = INITIAL_RECORDER_SNAPSHOT;
  const listeners = new Set<() => void>();
  let recorder: RecorderPort | null = null;
  let stream: MediaStream | null = null;
  /** The room track the recorded audio was cloned from. */
  let source: MediaStreamTrack | null = null;
  let saved = 0;
  let detach: (() => void) | null = null;
  let pending: Promise<void> | null = null;
  let writes: Promise<void> = Promise.resolve();
  let lastSegment = 0;
  let audioEnabled = true;
  let generation = 0;
  let disposed = false;

  function publish(patch: Partial<SessionRecorderSnapshot>) {
    if (disposed) return;
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  }
  function release() {
    detach?.();
    detach = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    source = null;
  }
  /** Stops the MediaRecorder; resolves once its last slice is saved. */
  function stopRecorder() {
    const current = recorder;
    recorder = null;
    if (!current) return writes;
    // The last slice arrives before "stop"; `writes` is read after it, so it includes that slice.
    return new Promise<void>((resolve) => {
      current.onstop = () => resolve();
      current.onerror = () => resolve();
      if (current.state === "inactive") resolve();
      else current.stop();
    }).then(() => writes);
  }
  function interrupt(error: RecorderErrorCode, cameraLost = false) {
    if (!recorder) return;
    void stopRecorder();
    release();
    publish({ status: "error", stream: null, error, cameraLost });
  }

  function watch(watched: MediaStream) {
    const tracks = watched.getTracks();
    const lost = (event: Event) =>
      interrupt("device-lost", event.target === watched.getVideoTracks()[0]);
    tracks.forEach((track) => track.addEventListener("ended", lost));
    detach = () =>
      tracks.forEach((track) => track.removeEventListener("ended", lost));
  }
  /** A clone, so the room keeps control of its own track and muting stays independent. */
  function cloneAudio(track: MediaStreamTrack) {
    const audio = track.clone();
    audio.enabled = audioEnabled;
    source = track;
    return audio;
  }
  /** Starts one MediaRecorder file over `stream`; false when the browser refuses. */
  function record(target: MediaStream, mimeType: string, after: number) {
    let media: RecorderPort;
    try {
      media = createRecorder(target, {
        mimeType,
        videoBitsPerSecond: RECORDING_VIDEO_BITS_PER_SECOND,
        audioBitsPerSecond: RECORDING_AUDIO_BITS_PER_SECOND,
      });
    } catch {
      return false;
    }
    // Start time keeps segments in order and apart, even when two tabs open the same interview.
    const segment = Math.max(now(), after + 1);
    lastSegment = segment;
    let seq = 0;
    media.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      const chunk = event.data;
      const index = seq++;
      saved += chunk.size;
      writes = writes
        .then(() =>
          buffer.append(segment, index, media.mimeType || mimeType, chunk),
        )
        .catch(() => undefined);
      publish({ bytes: saved });
      if (saved >= RECORDING_CAPTURE_LIMIT_BYTES && recorder === media) {
        void stopRecorder();
        release();
        publish({ status: "stopped", stream: null, limitReached: true });
      }
    };
    media.onerror = () => {
      if (recorder === media) interrupt("failed");
    };
    media.onstop = () => {
      if (recorder === media) interrupt("device-lost");
    };
    try {
      media.start(RECORDING_TIMESLICE_MS);
    } catch {
      return false;
    }
    recorder = media;
    return true;
  }

  async function begin() {
    const current = ++generation;
    publish({ status: "requesting", error: null, cameraLost: false });
    if (!secure()) {
      publish({ status: "error", error: "insecure" });
      return;
    }
    const mimeType = pickRecordingMimeType(isTypeSupported);
    if (!mimeType) {
      publish({ status: "error", error: "unsupported" });
      return;
    }
    let earlier: BufferedSegment[] = [];
    try {
      earlier = await buffer.load();
    } catch {
      earlier = [];
    }
    const [camera, microphone] = await Promise.allSettled([
      (async () => getUserMedia({ video: RECORDING_VIDEO_CONSTRAINTS }))(),
      microphoneTrack(),
    ]);
    const acquired = camera.status === "fulfilled" ? camera.value : null;
    const releaseCamera = () =>
      acquired?.getTracks().forEach((track) => track.stop());
    if (current !== generation || disposed) {
      releaseCamera();
      return;
    }
    if (camera.status === "rejected") {
      publish({ status: "error", error: captureError(camera.reason) });
      return;
    }
    if (microphone.status === "rejected") {
      releaseCamera();
      publish({ status: "error", error: microphoneError(microphone.reason) });
      return;
    }
    const video = acquired?.getVideoTracks()[0];
    if (
      video?.readyState !== "live" ||
      microphone.value.readyState !== "live"
    ) {
      releaseCamera();
      publish({ status: "error", error: "no-device" });
      return;
    }
    const combined = combine([video, cloneAudio(microphone.value)]);
    stream = combined;
    watch(combined);
    saved = earlier.reduce((total, item) => total + item.bytes, 0);
    const before = saved;
    const latest = earlier.reduce(
      (max, item) => Math.max(max, item.segment),
      lastSegment,
    );
    if (!record(combined, mimeType, latest)) {
      release();
      publish({ status: "error", stream: null, error: "unsupported" });
      return;
    }
    publish({
      status: "recording",
      started: true,
      stream: combined,
      error: null,
      bytes: before,
      resumed: earlier.some((item) => item.bytes > 0),
    });
  }

  /** The Candidate changed microphone: same camera, new audio, next segment. */
  function switchMicrophone(next: MediaStreamTrack | null) {
    if (!recorder || !stream || !next || next === source) return;
    const video = stream.getVideoTracks()[0];
    const mimeType = pickRecordingMimeType(isTypeSupported);
    if (next.readyState !== "live" || !video || !mimeType) return;
    const previous = stream.getAudioTracks();
    detach?.();
    void stopRecorder();
    previous.forEach((track) => track.stop());
    const combined = combine([video, cloneAudio(next)]);
    stream = combined;
    watch(combined);
    if (!record(combined, mimeType, lastSegment)) {
      release();
      publish({ status: "error", stream: null, error: "failed" });
      return;
    }
    publish({ stream: combined });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Opens the camera and microphone and starts a segment. Errors are published, never thrown. */
    start(): Promise<void> {
      if (disposed || recorder || snapshot.limitReached)
        return Promise.resolve();
      pending ??= begin().finally(() => {
        pending = null;
      });
      return pending;
    },
    setMicrophoneTrack: switchMicrophone,
    /** Ends the current segment and releases the devices. Resolves once every slice is saved. */
    async stop() {
      generation++;
      await pending;
      const done = stopRecorder();
      release();
      publish({ status: "stopped", stream: null });
      await done;
    },
    /** Follows the room's microphone mute: a muted Candidate is recorded as silence. */
    setAudioEnabled(enabled: boolean) {
      audioEnabled = enabled;
      stream?.getAudioTracks().forEach((track) => (track.enabled = enabled));
    },
    /** Unmount: stop without waiting. Saved slices stay in the buffer for the next page load. */
    dispose() {
      if (disposed) return;
      generation++;
      void stopRecorder();
      release();
      disposed = true;
      listeners.clear();
    },
  };
}
export type SessionRecorder = ReturnType<typeof createSessionRecorder>;

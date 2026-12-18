import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRecordingStore } from "@/features/interview/recording/recording-buffer";
import { createSessionRecorder } from "@/features/interview/recording/session-recorder";
import {
  asStream,
  FakeAvStream,
  FakeMediaRecorder,
  FakeTrack,
  namedError,
} from "./recording-fakes";

let clock = 1_000;
function setup(
  getUserMedia = vi.fn(async () => asStream(new FakeAvStream())),
  store = createMemoryRecordingStore(),
  room = new FakeTrack("audio"),
  microphoneTrack = vi.fn(async () => room as unknown as MediaStreamTrack),
) {
  const buffer = store.open("candidate-1", "interview-a");
  const recorder = createSessionRecorder({
    buffer,
    microphoneTrack,
    combine: (tracks) => {
      const [video, audio] = tracks as unknown as FakeTrack[];
      return asStream(new FakeAvStream(video, audio));
    },
    getUserMedia,
    createRecorder: (stream, options) =>
      new FakeMediaRecorder(stream, options) as unknown as MediaRecorder,
    isTypeSupported: (type) => FakeMediaRecorder.isTypeSupported(type),
    secure: () => true,
    now: () => clock,
  });
  return { recorder, buffer, store, getUserMedia, room, microphoneTrack };
}
const recorded = () =>
  FakeMediaRecorder.latest().stream as unknown as FakeAvStream;
const track = (fake: FakeTrack) => fake as unknown as MediaStreamTrack;
beforeEach(() => {
  clock = 1_000;
  FakeMediaRecorder.reset();
});
afterEach(() => vi.restoreAllMocks());

describe("starting", () => {
  it("records camera and microphone together at the modest bitrate, in 5 s slices", async () => {
    const { recorder, getUserMedia, room } = setup();
    await recorder.start();
    // Camera only: the audio is a clone of the room microphone, never a second capture.
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
      video: expect.objectContaining({ width: { ideal: 640 } }),
    });
    expect(recorded().audio).toBe(room.clones[0]);
    const media = FakeMediaRecorder.latest();
    expect(media.options).toEqual({
      mimeType: "video/webm;codecs=vp8,opus",
      videoBitsPerSecond: 500_000,
      audioBitsPerSecond: 48_000,
    });
    expect(media.timeslice).toBe(5_000);
    expect(recorder.getSnapshot()).toMatchObject({
      status: "recording",
      started: true,
      resumed: false,
      error: null,
    });
    expect(recorder.getSnapshot().stream).toBe(media.stream);
  });

  it.each([
    ["NotAllowedError", "permission-denied"],
    ["SecurityError", "permission-denied"],
    ["NotFoundError", "no-device"],
    ["NotReadableError", "device-unavailable"],
    ["TypeError", "failed"],
  ])(
    "reports a %s camera request as %s and records nothing",
    async (name, code) => {
      const { recorder } = setup(vi.fn().mockRejectedValue(namedError(name)));
      await recorder.start();
      expect(recorder.getSnapshot()).toMatchObject({
        status: "error",
        error: code,
        started: false,
      });
      expect(FakeMediaRecorder.instances).toHaveLength(0);
    },
  );

  it("treats a stream without a camera track as no device and releases it", async () => {
    const stream = new FakeAvStream(null);
    const { recorder, room } = setup(vi.fn(async () => asStream(stream)));
    await recorder.start();
    expect(recorder.getSnapshot()).toMatchObject({
      status: "error",
      error: "no-device",
    });
    expect(stream.audio?.stop).toHaveBeenCalled();
    expect(room.stop).not.toHaveBeenCalled();
  });

  it.each([
    ["permission-denied", "permission-denied"],
    ["constraints", "no-device"],
    ["device-unavailable", "device-unavailable"],
    ["unknown", "failed"],
  ])(
    "reports a %s microphone as %s and releases the camera",
    async (code, expected) => {
      const stream = new FakeAvStream();
      const { recorder } = setup(
        vi.fn(async () => asStream(stream)),
        createMemoryRecordingStore(),
        new FakeTrack("audio"),
        vi.fn().mockRejectedValue({ code }),
      );
      await recorder.start();
      expect(recorder.getSnapshot()).toMatchObject({
        status: "error",
        error: expected,
      });
      expect(stream.video?.stop).toHaveBeenCalled();
      expect(FakeMediaRecorder.instances).toHaveLength(0);
    },
  );

  it("refuses a browser that cannot record video before asking for the camera", async () => {
    FakeMediaRecorder.supported = new Set();
    const { recorder, getUserMedia } = setup();
    await recorder.start();
    expect(recorder.getSnapshot().error).toBe("unsupported");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("recovers after the Candidate allows the camera", async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(namedError("NotAllowedError"))
      .mockImplementation(async () => asStream(new FakeAvStream()));
    const { recorder } = setup(getUserMedia);
    await recorder.start();
    expect(recorder.getSnapshot().status).toBe("error");
    await recorder.start();
    expect(recorder.getSnapshot()).toMatchObject({
      status: "recording",
      error: null,
    });
  });
});

describe("recording", () => {
  it("saves every slice as it arrives and the last one on stop", async () => {
    const { recorder, buffer } = setup();
    await recorder.start();
    const media = FakeMediaRecorder.latest();
    media.emit([1, 2]);
    media.emit([3]);
    expect(recorder.getSnapshot().bytes).toBe(3);
    await recorder.stop();
    const [segment] = await buffer.load();
    expect(segment.mimeType).toBe("video/webm;codecs=vp8,opus");
    expect(segment.bytes).toBe(4);
    expect(recorder.getSnapshot().status).toBe("stopped");
    expect(
      (media.stream as unknown as FakeAvStream).video?.stop,
    ).toHaveBeenCalled();
  });

  it("continues a reloaded interview as a new segment of the same recording", async () => {
    const store = createMemoryRecordingStore();
    const before = setup(undefined, store);
    await before.recorder.start();
    FakeMediaRecorder.latest().emit([1, 2, 3]);
    // The page reloads: the recorder is dropped, the slices it saved stay (the fake's last slice
    // adds one byte).
    before.recorder.dispose();
    await vi.waitFor(async () =>
      expect((await before.buffer.load())[0]?.bytes).toBe(4),
    );
    clock = 500; // an earlier wall clock still sorts after the saved segment

    const after = setup(undefined, store);
    await after.recorder.start();
    expect(after.recorder.getSnapshot()).toMatchObject({
      resumed: true,
      bytes: 4,
    });
    FakeMediaRecorder.latest().emit([4]);
    await after.recorder.stop();
    const segments = await after.buffer.load();
    expect(segments).toHaveLength(2);
    expect(segments[1].segment).toBeGreaterThan(segments[0].segment);
    expect(segments.map((segment) => segment.bytes)).toEqual([4, 2]);
  });

  it("keeps what was recorded when the camera is unplugged, and can start again", async () => {
    const { recorder, buffer } = setup();
    await recorder.start();
    const media = FakeMediaRecorder.latest();
    media.emit([1]);
    (media.stream as unknown as FakeAvStream).video?.unplug();
    expect(recorder.getSnapshot()).toMatchObject({
      status: "error",
      error: "device-lost",
      cameraLost: true,
      started: true,
      stream: null,
    });
    await recorder.start();
    expect(recorder.getSnapshot().status).toBe("recording");
    await recorder.stop();
    expect((await buffer.load()).length).toBe(2);
  });

  it("follows the room's microphone mute on the recorded track", async () => {
    const { recorder, room } = setup();
    recorder.setAudioEnabled(false);
    await recorder.start();
    const stream = recorded();
    expect(stream.audio?.enabled).toBe(false);
    recorder.setAudioEnabled(true);
    expect(stream.audio?.enabled).toBe(true);
    expect(stream.video?.enabled).toBe(true);
    expect(room.enabled).toBe(true);
  });

  it("records the newly chosen microphone as the next segment on the same camera", async () => {
    const { recorder, buffer, getUserMedia, room } = setup();
    await recorder.start();
    const first = recorded();
    FakeMediaRecorder.latest().emit([1, 2]);

    const headset = new FakeTrack("audio", "usb-headset");
    recorder.setMicrophoneTrack(track(headset));
    expect(FakeMediaRecorder.instances).toHaveLength(2);
    expect(recorded().audio).toBe(headset.clones[0]);
    expect(recorded().video).toBe(first.video);
    expect(first.audio?.stop).toHaveBeenCalled();
    expect(first.video?.stop).not.toHaveBeenCalled();
    expect(room.stop).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(recorder.getSnapshot()).toMatchObject({ status: "recording" });
    expect(recorder.getSnapshot().stream).toBe(
      FakeMediaRecorder.latest().stream,
    );

    // The same track again, or no track while the room reopens it, changes nothing.
    recorder.setMicrophoneTrack(track(headset));
    recorder.setMicrophoneTrack(null);
    expect(FakeMediaRecorder.instances).toHaveLength(2);

    FakeMediaRecorder.latest().emit([3]);
    await recorder.stop();
    const segments = await buffer.load();
    expect(segments.map((segment) => segment.bytes)).toEqual([3, 2]);
    expect(recorder.getSnapshot().bytes).toBe(5);
    expect(first.video?.stop).toHaveBeenCalled();
  });

  it("stops the recording when the recorded microphone is unplugged", async () => {
    const { recorder, room } = setup();
    await recorder.start();
    room.unplug();
    expect(recorder.getSnapshot()).toMatchObject({
      status: "error",
      error: "device-lost",
      cameraLost: false,
    });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LISTEN_SUBPROTOCOL,
  createListenTransport,
  listenUrl,
  type ListenEvent,
} from "@/features/interview/audio/listen-transport";
import { FakeSocket } from "../transport/fake-socket";

function setup() {
  const events: ListenEvent[] = [];
  const transport = createListenTransport(
    "ws://api/interviews/i-1/listen",
    (event) => events.push(event),
    FakeSocket.create,
  );
  return { transport, events, socket: FakeSocket.latest() };
}

const json = (socket: FakeSocket) =>
  socket.sent
    .filter((frame) => typeof frame === "string")
    .map((frame) => JSON.parse(frame) as Record<string, unknown>);
const binary = (socket: FakeSocket) =>
  socket.sent.filter((frame) => typeof frame !== "string");

describe("listen transport", () => {
  beforeEach(() => FakeSocket.reset());

  it("builds the listen URL next to the live socket", () => {
    expect(listenUrl("http://localhost:8080/", "a b")).toBe(
      "ws://localhost:8080/interviews/a%20b/listen",
    );
  });

  it("offers the listen subprotocol", () => {
    const { socket } = setup();
    expect(socket.protocols).toEqual([LISTEN_SUBPROTOCOL]);
    expect(socket.url).toBe("ws://api/interviews/i-1/listen");
  });

  it("sends audio only between start and stop", () => {
    const { transport, socket } = setup();
    socket.open();
    transport.sendPcm(new ArrayBuffer(4));
    transport.start(3);
    transport.sendPcm(new ArrayBuffer(4));
    transport.stop();
    transport.sendPcm(new ArrayBuffer(4));
    expect(json(socket)).toEqual([
      { type: "start", position: 3 },
      { type: "stop" },
    ]);
    expect(binary(socket)).toHaveLength(1);
  });

  it("sends a start asked before the socket opened once it opens, but no audio from before", () => {
    const { transport, socket } = setup();
    transport.start(2);
    transport.sendPcm(new ArrayBuffer(4));
    socket.open();
    transport.sendPcm(new ArrayBuffer(4));
    expect(json(socket)).toEqual([{ type: "start", position: 2 }]);
    expect(binary(socket)).toHaveLength(1);
  });

  it("parses server events and ignores unknown ones", () => {
    const { socket, events } = setup();
    socket.open();
    socket.receive({ type: "speech.started" });
    socket.receive({ type: "something.new" });
    socket.receive("not json");
    socket.receive({ type: "transcript", text: "Do you mean Kafka?" });
    socket.receive({ type: "unavailable", reason: "quota" });
    expect(events).toEqual([
      { type: "speech.started" },
      { type: "transcript", text: "Do you mean Kafka?" },
      { type: "unavailable", reason: "quota" },
    ]);
  });

  it("reports a socket the server closed as unavailable, but not one it closed itself", () => {
    const dropped = setup();
    dropped.socket.open();
    dropped.socket.drop(4001);
    expect(dropped.events).toEqual([{ type: "unavailable", reason: "closed" }]);

    const closed = setup();
    closed.socket.open();
    closed.transport.close();
    closed.socket.drop(1000);
    expect(closed.events).toEqual([]);
    expect(closed.socket.closedWith).toBe(1000);
  });

  it("uses the browser WebSocket by default", () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    createListenTransport("ws://api/x/listen", () => {});
    expect(FakeSocket.latest().url).toBe("ws://api/x/listen");
    vi.unstubAllGlobals();
  });
});

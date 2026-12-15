/** The voice interruption listen socket (KAN-419, docs/interview-ws-protocol.md). The browser streams 16 kHz
 * PCM16 while the interviewer speaks; the API relays it to Azure Voice Live and sends back what it heard. */
export const LISTEN_SUBPROTOCOL = "rolecue.listen.v1";

export type ListenEvent =
  | { type: "speech.started" }
  | { type: "speech.stopped" }
  | { type: "transcript"; text: string }
  /** `closed` is a socket the server ended (another tab, the interview ended). */
  | { type: "unavailable"; reason: string };

export interface ListenTransport {
  start(position: number): void;
  stop(): void;
  sendPcm(pcm: ArrayBuffer): void;
  close(): void;
}

const OPEN = 1;

export function listenUrl(apiBaseUrl: string, interviewId: string) {
  const base = apiBaseUrl.replace(/\/+$/, "").replace(/^http/, "ws");
  return `${base}/interviews/${encodeURIComponent(interviewId)}/listen`;
}

function parse(data: unknown): ListenEvent | null {
  if (typeof data !== "string") return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const { type, text, reason } = message as Record<string, unknown>;
  switch (type) {
    case "speech.started":
    case "speech.stopped":
      return { type };
    case "transcript":
      return typeof text === "string" ? { type, text } : null;
    case "unavailable":
      return { type, reason: typeof reason === "string" ? reason : "service" };
  }
  return null;
}

/** Opens the socket at once. Audio is sent only between start() and stop() on an open socket, never queued. */
export function createListenTransport(
  url: string,
  onEvent: (event: ListenEvent) => void,
  makeSocket: (url: string, protocols: string[]) => WebSocket = (u, p) =>
    new WebSocket(u, p),
): ListenTransport {
  const socket = makeSocket(url, [LISTEN_SUBPROTOCOL]);
  socket.binaryType = "arraybuffer";
  let active = false;
  let pendingStart: number | null = null;
  let closedByUs = false;
  const open = () => socket.readyState === OPEN;
  const control = (message: Record<string, unknown>) =>
    socket.send(JSON.stringify(message));

  socket.onopen = () => {
    if (pendingStart !== null)
      control({ type: "start", position: pendingStart });
    pendingStart = null;
  };
  socket.onmessage = (event: MessageEvent) => {
    const parsed = parse(event.data);
    if (parsed) onEvent(parsed);
  };
  socket.onclose = () => {
    active = false;
    if (!closedByUs) onEvent({ type: "unavailable", reason: "closed" });
  };

  return {
    start(position) {
      active = true;
      if (open()) control({ type: "start", position });
      else pendingStart = position;
    },
    stop() {
      active = false;
      pendingStart = null;
      if (open()) control({ type: "stop" });
    },
    sendPcm(pcm) {
      if (active && open()) socket.send(pcm);
    },
    close() {
      closedByUs = true;
      active = false;
      socket.close(1000);
    },
  };
}

/** The live caption (KAN-418): what the browser's own recognizer hears while the Candidate records.
 * Display only: it never reaches the server. The draft to confirm comes from the server's STT. */

export interface LiveCaptionSnapshot {
  /** False when the browser has no recognizer or a fatal error happened: render nothing. */
  available: boolean;
  listening: boolean;
  /** Finals of earlier recognizer runs, then this run's finals and interim words. */
  text: string;
}
/** Minimal shape used here; lib.dom has no Web Speech types. */
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

// Errors a restart cannot fix: no permission, no service, no microphone.
const FATAL = new Set([
  "not-allowed",
  "service-not-allowed",
  "network",
  "audio-capture",
]);

export function getSpeechRecognition(
  scope: object = globalThis,
): SpeechRecognitionCtor | null {
  const found = scope as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return found.SpeechRecognition ?? found.webkitSpeechRecognition ?? null;
}

const join = (...parts: string[]) =>
  parts.join(" ").replace(/\s+/g, " ").trim();

export function createLiveCaption({
  Recognition = getSpeechRecognition(),
  lang = "en-US",
}: { Recognition?: SpeechRecognitionCtor | null; lang?: string } = {}) {
  let snapshot: LiveCaptionSnapshot = {
    available: Recognition !== null,
    listening: false,
    text: "",
  };
  // Text of finished recognizer runs; Chrome ends a run by itself after silence or about a minute.
  let committed = "";
  let current = "";
  let recognition: SpeechRecognitionLike | null = null;
  let wanted = false;
  const listeners = new Set<() => void>();

  function publish(patch: Partial<LiveCaptionSnapshot>) {
    const next = { ...snapshot, ...patch, text: join(committed, current) };
    if (
      next.available === snapshot.available &&
      next.listening === snapshot.listening &&
      next.text === snapshot.text
    )
      return;
    snapshot = next;
    listeners.forEach((listener) => listener());
  }
  function detach(target: SpeechRecognitionLike) {
    target.onresult = target.onerror = target.onend = null;
  }
  function giveUp() {
    wanted = false;
    if (recognition) detach(recognition);
    recognition = null;
    publish({ available: false, listening: false });
  }
  // shortcut: no back-off between restarts; a fast end loop is only possible on errors we treat as fatal. Add one if Chrome shows tight loops.
  function open() {
    if (!Recognition || !snapshot.available) return;
    const next = new Recognition();
    next.lang = lang;
    next.continuous = true;
    next.interimResults = true;
    next.onresult = (event) => {
      // Each result is a phrase of its own; without a space two sentences run together.
      current = join(
        ...Array.from(event.results, (result) => result[0].transcript),
      );
      publish({});
    };
    next.onerror = (event) => {
      if (FATAL.has(event.error)) giveUp();
    };
    next.onend = () => {
      if (recognition !== next) return;
      detach(next);
      recognition = null;
      // Interim words heard just before the end stay: the run will not send them as finals any more.
      committed = join(committed, current);
      current = "";
      if (wanted) open();
      else publish({ listening: false });
    };
    try {
      next.start();
    } catch {
      giveUp();
      return;
    }
    recognition = next;
    publish({ listening: true });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (!snapshot.available) return;
      wanted = true;
      // A run still stopping restarts on its end.
      if (!recognition) open();
      else publish({ listening: true });
    },
    stop() {
      if (wanted && recognition) recognition.stop();
      wanted = false;
      publish({ listening: false });
    },
    reset() {
      committed = current = "";
      publish({});
    },
    dispose() {
      wanted = false;
      if (recognition) {
        detach(recognition);
        recognition.abort();
      }
      recognition = null;
      publish({ listening: false });
    },
  };
}
export type LiveCaption = ReturnType<typeof createLiveCaption>;

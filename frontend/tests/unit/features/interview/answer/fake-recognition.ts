import type { SpeechRecognitionLike } from "@/features/interview/answer/live-caption";

type Result = { isFinal: boolean; 0: { transcript: string } };

/** A browser speech recognizer the tests drive by hand. */
export class FakeRecognition implements SpeechRecognitionLike {
  static instances: FakeRecognition[] = [];
  static last() {
    return FakeRecognition.instances.at(-1);
  }
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: SpeechRecognitionLike["onresult"] = null;
  onerror: SpeechRecognitionLike["onerror"] = null;
  onend: SpeechRecognitionLike["onend"] = null;
  started = 0;
  stopped = 0;
  aborted = 0;
  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    this.started += 1;
  }
  stop() {
    this.stopped += 1;
  }
  abort() {
    this.aborted += 1;
  }
  /** The whole result list of this run so far, as the browser sends it. */
  emit(...results: Array<[text: string, final: boolean]>) {
    const list: Result[] = results.map(([transcript, isFinal]) => ({
      isFinal,
      0: { transcript },
    }));
    this.onresult?.({ resultIndex: 0, results: list });
  }
  end() {
    this.onend?.();
  }
  fail(error: string) {
    this.onerror?.({ error });
  }
}

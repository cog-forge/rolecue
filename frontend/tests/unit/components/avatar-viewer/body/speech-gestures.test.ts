import { describe, expect, it } from "vitest";
import {
  beatAt,
  planGestures,
} from "@/components/avatar-viewer/body/speech-gestures";

const say = (text: string) =>
  text.split(" ").map((word, i) => ({
    text: word,
    offset_ms: i * 400,
    duration_ms: 360,
  }));
const text =
  "Thanks for sharing that. Could you describe the architecture you chose and why it worked under heavy traffic?";

describe("planGestures", () => {
  it("spreads gestures over a line and never repeats one", () => {
    const { gestures } = planGestures(say(text), text, [], () => 0);
    expect(gestures.length).toBeGreaterThan(1);
    gestures.slice(1).forEach(({ at, name }, i) => {
      expect(at - gestures[i].at).toBeGreaterThan(2500);
      expect(name).not.toBe(gestures[i].name);
    });
  });
  it("offers a hand with a question", () => {
    const question = "Could you describe the architecture you chose?";
    const { gestures } = planGestures(say(question), question, [], () => 0);
    expect(gestures[0]).toMatchObject({ at: 0, name: "offer" });
  });
  it("lets the server decide when it asks for a gesture", () => {
    const cues = [
      { offset_ms: 200, kind: "gesture", name: "greet" },
      { offset_ms: 900, kind: "gesture", name: "nod" },
      { offset_ms: 950, kind: "gesture", name: "backflip" },
    ] as const;
    const { gestures, nods } = planGestures(say(text), text, cues, () => 0);
    expect(gestures[0]).toEqual({ at: 200, name: "greet" });
    expect(gestures.filter(({ at }) => at < 3000)).toHaveLength(1);
    expect(nods).toEqual([900]);
  });
  it("beats on words with a meaning only", () => {
    const line = "It was the authentication service";
    const plan = planGestures(say(line), line);
    expect(plan.beats.map(({ at }) => at)).toEqual([1200]);
    expect(beatAt(plan, 1290)).toBeGreaterThan(0.5);
    expect(beatAt(plan, 400)).toBe(0);
  });
  it("copes with a line without words", () => {
    expect(planGestures([], "Hello.")).toEqual({
      gestures: [],
      beats: [],
      nods: [],
    });
  });
});

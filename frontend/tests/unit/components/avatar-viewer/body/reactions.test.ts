import { describe, expect, it } from "vitest";
import { createListener } from "@/components/avatar-viewer/body/reactions";

const say = (
  listener: ReturnType<typeof createListener>,
  text: string,
  speaking = true,
  dt = 0.1,
) => listener.listen(text, speaking, dt);

describe("createListener", () => {
  it("leans in when the answer gets concrete, once for the same detail", () => {
    const listener = createListener();
    expect(say(listener, "well")).toBeNull();
    expect(say(listener, "well we added a cache")).toMatchObject({
      feel: "curious",
      lean: true,
    });
    expect(say(listener, "well we added a cache", true, 6)).toBeNull();
  });

  it("encourages a candidate who is not sure", () => {
    const listener = createListener();
    expect(say(listener, "honestly I am not sure about that")).toMatchObject({
      feel: "encouraging",
    });
  });

  it("nods along with a long answer and waits kindly through a pause", () => {
    const listener = createListener();
    const long = Array.from({ length: 25 }, () => "so").join(" ");
    expect(say(listener, long)).toMatchObject({ feel: "friendly" });
    expect(say(listener, long, false, 5)).toMatchObject({
      feel: "encouraging",
    });
    expect(say(listener, long, false, 5)).toBeNull();
  });
});

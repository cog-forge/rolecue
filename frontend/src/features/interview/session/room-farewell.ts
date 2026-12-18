import { useEffect, useState } from "react";

type Phase = "waiting" | "playing" | "fading" | "finished" | "done";
type Ending = {
  completed: boolean;
  live: boolean;
  ready: boolean;
  reduced: boolean;
};

// Decide once at the live edge. Late assets and restored sessions cannot replay the goodbye.
export function useRoomFarewell({ completed, live, ready, reduced }: Ending) {
  const [phase, setPhase] = useState<Phase>("waiting");
  const eligible = live && ready && !reduced;
  if (phase === "waiting" && completed) setPhase(eligible ? "playing" : "done");
  const active = phase === "playing" || phase === "fading";
  if (active && !eligible) setPhase("done");
  useEffect(() => {
    if (!active) return;
    const fade = window.setTimeout(() => setPhase("fading"), 4350);
    const finish = window.setTimeout(() => setPhase("finished"), 4750);
    return () => {
      clearTimeout(fade);
      clearTimeout(finish);
    };
  }, [active]);
  return {
    active,
    finished: phase === "finished",
    fading: phase === "fading",
    skip: () => setPhase("done"),
  };
}

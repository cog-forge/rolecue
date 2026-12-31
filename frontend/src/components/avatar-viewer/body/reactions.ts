import type { CueEmotion } from "../motions/vocabulary";

/** How the interviewer takes what was just said. */
export type Reaction = { feel: CueEmotion; nod?: number; lean?: boolean };

const UNSURE =
  /\b(not (really )?sure|no idea|i (do not|don't|dont) know|i forgot|can(not|'t) remember|i haven't|never (used|done|tried))\b|không (biết|chắc|nhớ)|chưa (biết|làm|dùng)/i;
// Words that show the answer got concrete: a thing that was built, or a number.
const DETAIL =
  /\b(api|database|index|cache|query|thread|transaction|server|service|endpoint|test(s|ing)?|deploy(ed|ment)?|docker|kubernetes|queue|latency|memory|algorithm|framework|react|java|spring|python|sql|project|performance|security|pattern|because|for example|for instance)\b|\d+(\.\d+)?\s?(%|percent|ms|milliseconds|seconds|users|requests)/gi;

/** Seconds of silence after which the interviewer shows that there is no hurry. */
const QUIET = 4;
/** Words of an answer after which the interviewer shows that they follow. */
const STRETCH = 24;

/**
 * Listens to the live words of an answer and says, now and then, how a person across the desk would
 * take them. It judges nothing: it only notices what an attentive listener would notice.
 */
export function createListener() {
  let time = 0;
  let next = 0;
  let quiet = 0;
  let waited = false;
  let seen = 0;
  let details = 0;
  let followed = 0;
  let leans = 0;
  const after = (seconds: number, reaction: Reaction) => {
    next = time + seconds;
    return reaction;
  };
  return {
    reset() {
      quiet = seen = details = followed = 0;
      waited = false;
    },
    listen(heard: string, speaking: boolean, dt: number): Reaction | null {
      time += dt;
      quiet = speaking ? 0 : quiet + dt;
      if (speaking) waited = false;
      const words = heard.split(/\s+/).filter(Boolean);
      // A new recording starts its words again.
      if (words.length < seen - 4) this.reset();
      const fresh = words.slice(Math.max(0, seen - 3)).join(" ");
      const grew = words.length > seen;
      seen = words.length;
      if (quiet >= QUIET && !waited) {
        waited = true;
        return after(3, { feel: "encouraging", nod: 0.4 });
      }
      if (time < next) return null;
      if (grew && UNSURE.test(fresh))
        return after(6, { feel: "encouraging", nod: 0.7 });
      const found = heard.match(DETAIL)?.length ?? 0;
      if (found > details) {
        details = found;
        followed = words.length;
        return after(4.5, {
          feel: "curious",
          nod: 0.6,
          lean: leans++ % 2 === 0,
        });
      }
      if (words.length - followed >= STRETCH) {
        followed = words.length;
        return after(4, { feel: "friendly", nod: 0.9 });
      }
      return null;
    },
  };
}

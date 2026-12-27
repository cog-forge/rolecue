# Interview room refresh

Owner feedback of 2026-12-27, approved the same day. It covers the room a Candidate sits in, not the report.

## What changes

| # | Feedback | Behaviour |
|---|---|---|
| 1 | The Candidate should walk in | The interviewer already sits at the desk. The Candidate presses the handle, opens the door, walks to the chair and sits down, in about 8 seconds. Skip and Esc work at any time. Reduced motion starts in the chair. |
| 2 | The bar has too many controls | One state and one main button. Rare actions move into two menus: `?` (hear the question again, explain it, "I don't know") and `...` (conversation, type an answer, settings). Labels that repeat what is on screen go. The scene fills the window and the bar floats on it. |
| 3 | A small mistake means recording again | The Candidate edits the transcript in place, then sends it. "Add more" keeps the edits. |
| 4 | The avatar hardly moves | Hands gesture with the words, the body leans in to listen, writes while the answer is processed, breathes and changes how it sits. |
| 5 | bandup looks brighter and calmer | The light of both rooms is calculated in Blender and stored in a light map. Executive changes from dusk to a bright morning. |

## Rules

- **Editing** reverses one line of `SPEC-KAN-389-confirm-answer.md` ("The transcript cannot be edited"). `answer.confirm` takes an
  optional `text`. The edited text is stored and scored. The transcript as it was heard is kept next to it.
- In recruitment the Recruiter sees that an answer was edited, and can open what was heard. Practice shows nothing extra.
- Time up with an open draft sends the text as it stands on screen.
- The server still decides what is accepted: the same length limits as a typed answer, the same `take` check.
- Every action of the old bar stays reachable, also by keyboard.
- An avatar without finger bones, or without ARKit expressions, still sits, breathes and speaks.

## Approaches considered

- **Entrance.** Turning the old walking clip around was dropped: the interviewer has no walk any more, so the clip, its foot
  locks and the folder they carried are removed. The Candidate is a camera with two hands, driven by one clock.
- **Body language.** More recorded clips would need a clip for every pair of states. Chosen: the approach of bandup, where every
  frame builds the pose from a few springs and an arm solver, so gestures start, end and cross without a jump.
- **Editing.** Sending the edit as a typed answer needs no backend work, but it loses that the answer was spoken, its length and
  the original transcript. Chosen: extend `answer.confirm`.
- **Light.** More lamps in the browser cost frames and still have no bounce. Chosen: Cycles bakes one light map for each room.

## Not in this change

New rooms, new avatars, other voices, the scoring rubric.

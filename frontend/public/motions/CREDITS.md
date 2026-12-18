# Interviewer motion set (KAN-251)

Every clip in this folder is a VRM Animation (`.vrma`, `VRMC_vrm_animation` 1.0) played through
`@pixiv/three-vrm-animation`. The runtime never loads FBX. Clip names are the performance vocabulary
(KAN-250) plus `idle`, `thinking` and the separate entrance sequence. Built with
`bun scripts/motions/build-motion-set.ts <folder with the FBX downloads>`.

| Clip                | Source                                             | Part used                          | Duration | Size  | Budget |
| ------------------- | -------------------------------------------------- | ---------------------------------- | -------- | ----- | ------ |
| `idle.vrma`         | Mixamo "Breathing Idle"                            | whole clip, loop                   | 9.95 s   | 57 KB | 64 KB  |
| `nod.vrma`          | Mixamo "Head Nod Yes"                              | whole clip                         | 2.6 s    | 12 KB | 32 KB  |
| `greet.vrma`        | Mixamo "Standing Greeting"                         | 1.0–4.6 s                          | 3.6 s    | 36 KB | 48 KB  |
| `explain_hand.vrma` | Mixamo "Standing Arguing"                          | 5.2–8.8 s, 75 %                    | 3.6 s    | 48 KB | 64 KB  |
| `thinking.vrma`     | Mixamo "Thinking"                                  | 0.3–1.6 s, hold and reverse        | 1.3 s    | 16 KB | 48 KB  |
| `lean_in.vrma`      | Mixamo "Leaning"                                   | 0–2.6 s, torso and head only, 60 % | 2.6 s    | 7 KB  | 32 KB  |
| `listen.vrma`       | Keyframed in `scripts/motions/build-motion-set.ts` | loop                               | 3.2 s    | 9 KB  | 32 KB  |

The seven interview clips total 187 KiB. A clip over its budget (`src/components/avatar-viewer/motions/vocabulary.ts`) is
refused at load time.

## Full-body entrance (KAN-428)

Build `entrance.vrma` (16.57 s, 193 KiB, budget 256 KiB) with
`bun scripts/motions/build-entrance.ts <entrance-folder> <gesture-folder>`.
The gesture folder supplies Standing Greeting. The other six files come from the entrance folder.
In playback order the Mixamo sources are Open Door Outwards, Walking, Stop Walking (0–2.2 s),
Left Turn, Standing Greeting (1.05–4.35 s), Sitting-Talk-1 (0.7–4.4 s) and Seated-Idle-3
(0–2.8 s). This sequence retains hip translation and leg rotations at 30 FPS.
See `docs/avatar-playground.md` for contact and seated loop checks.

## End-of-session farewell (KAN-433)

The rise references the converted Sitting-Talk-1 poses in `entrance.vrma` from
frame 433 back to 320 with a new weight-transfer curve. Standing Greeting runs
forward from frame 236, blended before foot IK. The dossier, gaze and speech
remain live. Both sources use the Mixamo terms below. No extra motion download
or standalone FBX is distributed.

Regenerate the timing table from the frontend directory with
`blender --background --python scripts/motions/build-farewell.py` (Blender 5),
then `bunx prettier --write src/components/avatar-viewer/motions/rise.json`.

## Mixamo

- **Source:** Adobe Mixamo (<https://www.mixamo.com>), downloaded by the RoleCue team with
  the default character: FBX Binary, Without Skin, 30 FPS.
- **License:** Adobe's Mixamo FAQ allows the animations to be used royalty-free in personal, commercial
  and non-profit projects, but not redistributed as raw animation files on their own. RoleCue ships only
  the converted clips inside the product; the FBX downloads are not committed.
  Adobe General Terms: <https://www.adobe.com/legal/terms.html>.
- **Conversion** (`scripts/motions/convert-mixamo.ts`): retargeting adapted from the three-vrm examples
  (`packages/three-vrm/examples/humanoidAnimation/loadMixamoAnimation.js` and `mixamoVRMRigMap.js`),
  © pixiv Inc., MIT License. For the seven interview clips, hips and legs are dropped (the hips rotation is folded into the spine),
  so feet cannot slide; tracks are resampled to 20 FPS and reduced.

To replace a clip, download the new FBX with the same settings, edit the source list in
`build-motion-set.ts`, rebuild, update this table and repeat the rig check in
`docs/avatar-performance.md`.

Nothing here was copied from Amica or AIRI; their `.vrma` files keep their authors' licenses.

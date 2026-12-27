# KAN-432 room benchmark

From frontend/ after installing the locked dependencies and Playwright Chromium, run

```sh
node scripts/bench/run.mjs /absolute/path/to/avatar.vrm run1
```

Use a trusted local Playground VRM. On the original ThinkPad the path is
`.cache/mia.vrm` inside frontend/. Keep the headed Chromium window visible and
in front. Pause builds and other GPU workloads. Repeat with unique run names
and compare medians at the same DPR. Record the machine, power mode and refresh
rate. Inspect renderer in the output. SwiftShader and llvmpipe runs only support
relative software comparisons.

The runner bundles the live Executive scene, uses a fresh browser profile and
intercepts requests locally (no server, account, provider or storage access).
It writes .cache/run1.json and .cache/run1.png and prints a table. Use
`--empty` instead of the path for a room-only control. Both windows in this
control show the stationary candidate view without an avatar.

## Interpretation

- 1280 × 720, initial DPR 1, antialiasing, 1024² shadow map around the interviewer only. Compare final
  DPR per phase. Three consecutive two-second windows under 50 FPS reduce
  DPR to 0.8 for the scene, cutting the drawing buffer from 921,600 to
  589,824 pixels. This does not reduce shadow resolution or draw calls.
- Load is navigation to the frame callback after the first nonempty draw,
  including the benchmark bundle, local VRM and room assets. It excludes
  authentication, remote transfer and the rest of Next.js. Bundle bytes
  refer to the minified harness including dependencies.
- Intro follows the live director until completion (8.4 seconds).
  Conversation runs 30 seconds with simulated vowel weights. No real audio
  recognition, speech synthesis or network latency is measured.
- FPS is frames divided by elapsed sampling time. Frame intervals in ms
  use nearest-rank p50 and p95. Compare to 60 FPS and 16.7 ms. These are
  browser frame intervals, not GPU timestamps. Calls and triangles are
  per-frame averages from Three.js. Heap is a Chromium snapshot.
- Texture MiB estimates scene material and environment images using source
  buffer size or RGBA8 plus generated mipmaps. It excludes internal targets,
  shadow buffers and driver allocations. It is not total VRAM.
- Recheck motion and mouth behavior with
  `bun run test tests/unit/components/avatar-viewer tests/unit/scripts/room.test.ts`.
  Compare the same VRM in Playground at standard quality and repeat after
  integrating the farewell scene. The runner does not exercise farewell.

## Since the baked light (2026-12-27)

The room has one light map instead of 11 live lights. With an Avaturn interviewer a frame takes 53 draw
calls and about 144,000 triangles, against 108 and 238,920 before. Counted with SwiftShader; frame rates
on a real GPU have not been measured yet. The measurements below describe the old room.

## ThinkPad measurements (2026-12-18)

ThinkPad E14 Gen 7 (21SX0030VN), Core Ultra 7 255H, 15 GiB usable,
CachyOS Linux 7.3.8, AC performance profile, Xwayland 59.88 Hz,
Chromium 153.0.8010.12, ANGLE Mesa Intel Graphics (ARL), demo Mia.
Each row uses a new Chromium process. No warm-cache or remote load claim.
Frame columns show FPS / p50 ms / p95 ms. DPR is measured at phase end.

| Version    | Load ms | Intro               | Conversation        | End DPR |
| ---------- | ------: | ------------------- | ------------------- | ------: |
| Original 1 |    5269 | 59.05 / 16.7 / 17.9 | 60.01 / 16.7 / 17.9 |       1 |
| Original 2 |    4637 | 58.99 / 16.7 / 18.1 | 60 / 16.7 / 18      |       1 |
| Original 3 |    4546 | 59.10 / 16.7 / 18.1 | 60 / 16.6 / 18      |       1 |
| Final 1    |    5048 | 58.72 / 16.6 / 18.2 | 57.29 / 16.8 / 25   |       1 |
| Final 2    |    4865 | 58.99 / 16.6 / 18.2 | 60.01 / 16.7 / 17.6 |       1 |
| Final 3    |    5885 | 53.45 / 16.8 / 30   | 54.76 / 17.4 / 28.9 |     0.8 |

Final medians were 108 / 110 calls, 238920 / 238177 triangles and
53 / 55 MiB JS heap for intro / conversation. Both phases used 86 materials,
11 lights, 10 skinned meshes and about 112.83 MiB of textures. The harness
grew from 1420103 to 1420341 bytes. No sustained 60 FPS or speedup established.
The original and final sets ran at different times. The last run includes
a quality transition, so it is not an equal-quality comparison.

A separate interleaved preload experiment took 4561, 4662 and 4610 ms.
It lost two of three pairs against the original. The patch was discarded.
Playground A/B used the same avatar twice and SwiftShader for functional
motion and local lip-sync checks only.

After updating to main at b1b01b61 (including KAN-433), one additional
ThinkPad run at DPR 1 loaded in 4401 ms. Intro reached 55.44 FPS (p95
19.5 ms) and conversation reached 56.57 FPS (p95 19.3 ms). This smoke
run covers the integrated room through conversation only.

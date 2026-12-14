# KAN-417 · Voice benchmark: Azure today vs streaming STT vs Voice Live

Run `2026-12-14-japaneast-01`, 2026-12-14. Spec: `spec/SPEC-KAN-417-voice-benchmark.md`. Git SHA `da6882b1`.

> **Read this first.** About 15 minutes of audio were measured, so every gate is **indicative**: counts are shown with their
> denominators and one more failure could change a verdict. Latencies are measured from one machine to the Azure endpoints, not
> from a browser through the API, so use them to compare the arms, not as production figures. Turn-taking inputs are synthetic
> (see Limits).

## Result and recommended order for KAN-418 and KAN-419

- Order: **418 (streaming STT) first, then 419.**
- Spec rule: neither streaming path beats the current latency by 30% on short answers (G1), so by the rule neither is recommended on latency grounds alone.
- Voice Live fails the interruption or pause gate: use it only for the clarification segment with barge-in disabled and the manual stop kept, or defer 419.
- Reading, latency: the pre-registered G1 uses 2 to 5 s clips, where Fast Transcription already answers in about half a second, so it cannot show a gain. On the 28 s answers (G1b, not in the spec, n=2) the streaming wait stays near half a second while A's grows, and real interview answers last 30 to 180 s. The gain of streaming is on long answers.
- Reading, accuracy: the harness's own 16 kHz resampling costs A 8.9 points on the Vietnamese group (14.29% to 23.21%), so G4 against A's original-rate figure over-states the streaming arms' loss. At equal input A1 is +7.1 points and B -3.6 points from A (56 words each, indicative).
- Reading, barge-in: Voice Live reports the start of speech in a median 254 ms, the Speech SDK in 1278 ms; the client playback cut is on top of both.

| Gate | Arm | Verdict | Evidence |
|---|---|---|---|
| G1 latency | a1 | **fail** | median 1304 ms vs 1400 ms for A (93% of A; pass at 70% or less; n=16 vs 16) |
| G1 latency | b | **fail** | median 1488 ms vs 1400 ms for A (106% of A; pass at 70% or less; n=16 vs 16) |
| G1b latency, long answers (not in the spec) | a1 | **pass** | median 1418 ms vs 3154 ms for A on answers of about 28 s (45% of A; n=2 vs 2) |
| G1b latency, long answers (not in the spec) | b | **pass** | median 1446 ms vs 3154 ms for A on answers of about 28 s (46% of A; n=2 vs 2) |
| G2 no false interruption | a1 | **fail** | 3 of 6 distractor clips triggered speech or a transcript (silence triggered: false); pass at 1 or fewer and none on silence |
| G3 pauses | a1 | **fail** | 2 premature final transcripts in 2 runs with a 1.5 s pause; pass at 0; for A1 a final is a phrase boundary, not a turn end (the Candidate ends the turn) |
| G4 accuracy | a1 | **fail** | Vietnamese group WER 30.36% (17/56 words) vs 14.29% (8/56) for A on the same clips: +16.07 points; pass at +3 or less |
| G4b accuracy at equal input (not in the spec) | a1 | **fail** | Vietnamese group WER 30.36% (17/56 words) vs 23.21% (13/56) for A fed the same 16 kHz audio: +7.14 points; pass at +3 or less |
| G2 no false interruption | b | **fail** | 3 of 6 distractor clips triggered speech or a transcript (silence triggered: false); pass at 1 or fewer and none on silence |
| G3 pauses | b | **fail** | 2 premature final transcripts in 2 runs with a 1.5 s pause; pass at 0 |
| G4 accuracy | b | **fail** | Vietnamese group WER 19.64% (11/56 words) vs 14.29% (8/56) for A on the same clips: +5.36 points; pass at +3 or less |
| G4b accuracy at equal input (not in the spec) | b | **pass** | Vietnamese group WER 19.64% (11/56 words) vs 23.21% (13/56) for A fed the same 16 kHz audio: -3.57 points; pass at +3 or less |
| G5 mouth | sdk | **fail** | 0 of 6 utterances have visemes, monotonic offsets and a last offset within 150 ms of the audio length |
| G5 mouth | voicelive | **fail** | 0 of 6 utterances have visemes, monotonic offsets and a last offset within 150 ms of the audio length |
| G6 cost | all | reported | see Cost per session |

## Setup

| Item | Value |
|---|---|
| Speech resource region | `koreacentral` (Fast Transcription `2024-11-15`, locale `en-US`) |
| Voice Live | host `(resource in the Foundry endpoint)`, API `2026-04-10`, model `gpt-4o-mini`, voice `en-US-AvaNeural`, tier for pricing `std` |
| Speech SDK built | true |
| TTS path the production image runs | `rest` (the API Dockerfile builds without the `azure_sdk` tag) |
| Round trip to the Speech endpoint / the Foundry endpoint | 264 ms / 167 ms (TLS handshake; arms on different endpoints differ by this much before any processing) |
| Prices | Azure Retail Prices API, USD, koreacentral, read 2026-12-14 |

## Latency, short answers (S2)

Waits are from the end of speech. "Final" is the final transcript. "Next audio" is final plus the median runtime TTS wait
(842 ms on the `rest` path, because the runtime delivers whole audio); it is the same stand-in for all three arms. Voice Live's own
first reply audio includes the model's generation time, which the other arms exclude, so it is shown apart.

| Arm | OK / runs | First partial (from speech start) | Final | Next audio (like for like) | Native first reply audio |
|---|---|---|---|---|---|
| A · Fast Transcription (today) | 16 / 16 | not measured | 558 ms (399–826), n=16 | 1400 ms (1241–1668), n=16 | not measured |
| A1 · streaming STT | 16 / 16 | 1381 ms (826–2121), n=16 | 462 ms (271–562), n=16 | 1304 ms (1113–1404), n=16 | not measured |
| B · Voice Live | 16 / 16 | not measured | 646 ms (183–762), n=16 | 1488 ms (1025–1604), n=16 | 2054 ms (1633–2412), n=16 |

By first language of the speaker (final transcript wait):

| Group | A | A1 | B |
|---|---|---|---|
| vi | 570 ms (421–826), n=8 | 462 ms (271–533), n=8 | 624 ms (484–699), n=8 |
| zh | 487 ms (420–621), n=4 | 478 ms (444–529), n=4 | 706 ms (183–742), n=4 |
| ko | 490 ms (399–607), n=4 | 470 ms (427–562), n=4 | 646 ms (642–762), n=4 |

Turns the service closed before the Candidate had finished (S2 to S4, final transcript before the end of speech), and replies that
started while the Candidate was still talking:

| Arm | Runs with an early final transcript | Runs where a reply started early |
|---|---|---|
| A · Fast Transcription (today) | 0 of 21 | 0 of 21 |
| A1 · streaming STT | 7 of 21 | 0 of 21 |
| B · Voice Live | 7 of 21 | 0 of 21 |

For A the whole recording is sent after the stop, so nothing can close early. For A1 an early final is a phrase boundary, not a turn end.

## Accuracy (S2 clips, word error rate)

Same normalization as KAN-390. KAN-390 measured arm A on 48 Vietnamese-group clips at 26.79%; the rows below use the 16 clips of this run for every arm.

| Group | A | A1 | B |
|---|---|---|---|
| vi | 14.29% (8/56 words) | 30.36% (17/56 words) | 19.64% (11/56 words) |
| zh | 10.71% (3/28 words) | 14.29% (4/28 words) | 7.14% (2/28 words) |
| ko | 10.71% (3/28 words) | 14.29% (4/28 words) | 7.14% (2/28 words) |
| all | 12.50% (14/112 words) | 22.32% (25/112 words) | 13.39% (15/112 words) |

Control: arm A with the same clips resampled to 16 kHz, the format the streaming arms receive. If its error rate stays near A's, the
difference between A and the streaming arms is the recognition model, not my resampling.

| Group | A (original rate) | A at 16 kHz |
|---|---|---|
| vi | 14.29% (8/56 words) | 23.21% (13/56 words) |

## Long answers (S3) and technical vocabulary (S4)

| Arm | S3 final wait | S3 WER | S4 final wait | S4 WER | S4 marked terms missed |
|---|---|---|---|---|---|
| A · Fast Transcription (today) | 2312 ms (1920–2705), n=2 | 14.29% (14/98 words) | 1366 ms (1107–7142), n=3 | 1.01% (1/99 words) | 0 of 10 |
| A1 · streaming STT | 576 ms (565–586), n=2 | 30.61% (30/98 words) | 484 ms (471–567), n=3 | 9.09% (9/99 words) | 3 of 10 |
| B · Voice Live | 604 ms (547–662), n=2 | 22.45% (22/98 words) | 764 ms (703–848), n=3 | 2.02% (2/99 words) | 0 of 10 |

S4 uses one synthetic `en-IN` voice: it tests vocabulary and an accent proxy, not Vietnamese speech. Partial transcripts rewrite earlier words
88 times in A1 and 0 times in B across all runs.

## Turn-taking (S5 to S7)

Provider-side detection of the start of speech, measured on the quiet answers of S2 (time from the start of speech to the speech-start event): A1 1278 ms (723–2020), n=16, B 254 ms (183–498), n=16. This is the part of a barge-in the provider owns; the playback cut on the client comes on top.

S5 as designed (the Candidate starts over the avatar's echo at −20 dB) could not separate the onset: the echo alone is detected as speech from the first second, so a provider that is already "in speech" reports no new start. Treat S5 as inconclusive; the S2 figure above is the usable one.

| Arm | S5 barge-in detected | S5 delay from onset | S6 false interruptions | S7 premature finals (1.5 s / 3.0 s pauses) | S7 WER of all finals joined |
|---|---|---|---|---|---|
| A1 · streaming STT | 0 of 3 | not measured | 3 of 6 | 2 in 2 runs / 1 in 1 runs | 51.85% (14/27 words) |
| B · Voice Live | 1 of 3 | 4003 ms (4003–4003), n=1 | 3 of 6 | 2 in 2 runs / 1 in 1 runs | 29.63% (8/27 words) |

Per clip results are in `scenarios.csv`. Echo, "yeah", the noise burst and room noise are synthetic proxies, labelled as such in the manifest.

| Distractor | A1 | B |
|---|---|---|
| yeah | interrupted | interrupted |
| noise-burst | quiet | quiet |
| echo-12db | interrupted | interrupted |
| echo-20db | interrupted | interrupted |
| room-noise | quiet | quiet |
| silence | quiet | quiet |

Tuned configurations, run after the defaults failed G2 and G3 (not in the spec's plan): Voice Live with the filler-word filter on and 1.8 s of silence before the turn ends.

| Input | B default | B tuned |
|---|---|---|
| "yeah" | interrupted | interrupted |
| pause-1500/PNV/arctic_a0452 | 1 early finals | 1 early finals |
| pause-1500/THV/arctic_a0452 | 1 early finals | 0 early finals |
| pause-3000/HQTV/arctic_a0452 | 1 early finals | 1 early finals |

Waiting for a longer silence costs latency: the final transcript of the three pause runs arrives a median 611 ms (464–656), n=3 after the end of speech with the defaults and 1935 ms (1765–1959), n=3 with the tuned setting.

## Voice and mouth (S8)

| Path | OK / runs | Wait for complete audio / first audio | Visemes pass | Median drift (audio − last viseme) | Median energy correlation |
|---|---|---|---|---|---|
| rest | 6 / 6 | 842 ms (621–871), n=6 | 0 of 6 | no visemes | not computed |
| sdk | 6 / 6 | 1492 ms (1377–2160), n=6 | 0 of 6 | 342 ms | 0.56 (n=6) |
| voicelive | 6 / 6 | first audio 1482 ms (1005–1870), n=6 | 0 of 6 | 313 ms | 0.52 (n=6) |

The drift column is about a third of a second for both the SDK and Voice Live, so the last viseme comes before the end of the audio by a steady trailing silence rather than by a growing desynchronisation. The pass line was fixed at 150 ms before measuring and is applied as written.

The runtime delivers complete audio, so for `rest` and `sdk` the wait to first audio equals the wait for complete audio. The REST path used in production returns no visemes, so the avatar lip-syncs from the audio signal there. The correlation is a proxy: mouth-open visemes against the audio energy, computed when ffmpeg is installed.

## Cost per reference session

5 core questions of 250 characters, 90 s of answer each, one 20 s clarification exchange, 500 characters of framing. Prices 2026-12-14.

| Path | USD per session | Basis |
|---|---|---|
| A · Fast Transcription + TTS | 0.071 | list price (the Speech resource is on the free tier today: USD 0) |
| A1 · streaming STT + TTS | 0.151 | list price |
| Hybrid · A1 for answers, Voice Live for the clarification only | 0.170 | measured 7.9 audio tokens per input second and 19.8 per output second |
| B-full · Voice Live for the whole session | 0.183 | same token rates, tier `std`, sum of the speech and LLM audio meters (an upper bound) |

Within 2× of arm A: A1 false, hybrid false, B-full false.

## Spend against the plan

Planned ≈ 15 min of audio, ≈ 130 sessions, Voice Live cap US$3. Used: 17.5 min of audio sent, 3472 TTS characters, 145 calls, estimated US$1.220 (estimates at list price; see `tally.csv`). Caps of this run: 80 s, 15 sessions, US$0.50.

## Observed limits

- **round trip (TLS handshake)** (ok): Speech koreacentral endpoint 317 ms, Foundry endpoint 273 ms
- **Speech SDK build** (ok): built with azure_sdk: true; the production Dockerfile builds the `rest` TTS path
- **voice live handshake gpt-4o-mini** (ok): session accepted in 2053 ms; voice en-US-AvaNeural; viseme output echoed: true; tier std
- **Voice Live session setup** (dial to ready, median of the runs): 299 ms (287–375), n=33, p95 368.

## Not measured, and what the numbers cannot say

- Discarded: b S2: 16 runs discarded (the first attempt stopped reading at the first response.done, before the answer had ended).
- Discarded: b S3: 2 runs discarded (the first attempt stopped reading at the first response.done, before the answer had ended).
- Discarded: b S4: 3 runs discarded (the first attempt stopped reading at the first response.done, before the answer had ended).
- Echo: Voice Live's server echo cancellation needs the service's own playback as its reference and browsers apply their own, so the echo rows (a clean, attenuated copy of speech with no reference) are a worst case, not what a browser session would send.
- The harness resamples with a box filter; the 16 kHz control shows that costs arm A about nine points on the Vietnamese group, so A1 and B accuracy are probably understated. A re-run of A1 and B on the eight Vietnamese clips with a proper resampler was not made because it would cross the approved caps (150 calls, 18 minutes).
- The browser, the browser-to-API hop and the interview grading stage are not in any latency.
- Technical vocabulary on real Vietnamese speech, and false interruptions with a real microphone, room and speakers, were not measured: the inputs are L2-ARCTIC read sentences plus synthetic signals.
- Reconnect and network-loss behaviour of the product is out of scope; only session setup and observed session limits are recorded.


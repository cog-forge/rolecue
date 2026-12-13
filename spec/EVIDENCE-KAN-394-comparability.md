# KAN-394 · Comparability check, live run

Gate of [SPEC-KAN-394-adaptive-questions.md](SPEC-KAN-394-adaptive-questions.md). Run 2026-12-13 with the owner's
approval, on the production evaluation route: Azure Foundry, deployment `gpt-5.4`, no fallback, no retry.

Test: `TestLiveGradingIsComparableAcrossVariants` (`api/internal/pkg/ai/comparability_live_test.go`, tag `ai_live`).
One topic (database indexes) asked at three difficulties; each variant has a strong, a partial and a weak synthetic
answer; one criterion graded 0 to 4 with the same scoring guide; every cell graded twice (18 calls, 133 s).

| Answer quality | easy | medium | hard | Spread |
|---|---|---|---|---|
| strong  | 3, 3 | 4, 4 | 3, 3 | 1 |
| partial | 2, 2 | 2, 2 | 2, 2 | 0 |
| weak    | 0, 0 | 0, 0 | 0, 0 | 0 |

**Result: pass.** The rule is a spread of at most one point per answer quality across the variants, and strong
above weak. Repeat runs of the same cell never differed.

What this does and does not show: it is a small synthetic check of one criterion on one topic, so it supports
turning recruitment on but is not a calibration of every metric. The scoring code and the grading prompt carry no
difficulty (tests `TestNoScoringOrGradingInputCarriesADifficulty` and `TestGradingPromptNeverCarriesADifficulty`),
so a spread can only come from the model's reading of the question and answer. Re-run the live test after a change
of the grading model or prompt.

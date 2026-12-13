# Performance tests

| Folder | What | Open |
|---|---|---|
| `question-bank-save/` | Saving 50 questions into a bank of 1,000,000 (Question Bank 2.0) | `report.html` in a browser |

Each folder holds a self-contained `report.html` (no internet needed) and the raw logs under `raw/`.
The Go test lives in `api/internal/features/reusablebank/tests/perf_test.go` (`-tags=perf`).

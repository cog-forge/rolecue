# Currency: decisions, not bugs

Read this before reporting anything about money.

| What you see | Why it is intended |
|---|---|
| Every price on screen is in **USD** and coin packages are whole dollars ($1, $3, $12) | We sell in USD. |
| The UI never mentions VND | Decided 2026-12-31. VND is handled underneath. |
| **PayOS charges VND**, not a round number | PayOS only collects VND. The server converts the USD price at checkout with the current rate and keeps both amounts (`transactions.price_usd_cents`, `expected_vnd`). |
| The VND charged for the same package changes over time | It follows the exchange rate. |
| Salaries are multiples of 100 USD in demo data | Converted salaries were rounded (migration 000133). |
| Old transactions and revenue totals have cents | They are what was actually paid; history is never rounded. |

The rate comes from public feeds, with the newest row in `ai_fx_rates` as fallback (`api/internal/pkg/fxrate`).

Still a bug: a VND number formatted as USD (or the reverse), VND wording in our UI, totals that disagree
between pages, or a new demo package price that is not a whole dollar.

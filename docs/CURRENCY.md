# Currency: decisions, not bugs

Read this before reporting anything about money.

| What you see | Why it is intended |
|---|---|
| Coin packages, revenue and salaries are shown in **USD** | The product shows one currency to everybody (decided 2026-12). |
| **PayOS charges in VND** | PayOS only collects VND. The server converts the USD price at checkout with the newest rate in `ai_fx_rates` and keeps both amounts (`transactions.price_usd_cents`, `expected_vnd`). |
| The VND amount on the PayOS page is not a round number | It is the converted value of a whole-dollar price. |
| Prices are whole dollars ($1, $3, $12) | Converted prices were rounded **up** (migration 000133). |
| Salaries are multiples of 100 USD | Converted salaries were rounded to the nearest 100 (migration 000133). |
| Old transactions and revenue totals have cents | They are what was actually paid; history is never rounded. |

Still a bug: a VND number formatted as USD (or the reverse), totals that disagree between pages, or a new
price that is not a whole dollar in the demo data.

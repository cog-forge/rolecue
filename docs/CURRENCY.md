# Currency: decisions, not bugs

Read this before reporting anything about money.

| What you see | Why it is intended |
|---|---|
| Every price on screen is in **USD**, often with cents ($0.74) | The product shows one currency. Coin prices are stored in **VND** and converted for display at the current rate, so the USD figure is not round and moves with the rate. |
| The UI never mentions VND | Decided 2026-12-31. VND is handled underneath. |
| `coin_packages.price` is VND (19000, 59000) | It is the source of truth. PayOS collects exactly this amount. |
| `transactions` has `currency = 'USD'` plus `expected_vnd` | `expected_vnd` is what PayOS was asked for; `price_usd_cents` is what the buyer saw at that moment and never changes. |
| Salaries are typed and shown in USD, multiples of 100 in demo data | Salaries are never charged, so they have no VND side. |
| PayOS's own payment page shows VND | It is PayOS's page. |

The rate comes from public feeds, with the newest row in `ai_fx_rates` as fallback (`api/internal/pkg/fxrate`).

Still a bug: a VND number formatted as USD (or the reverse), VND wording in our UI, or totals that
disagree between pages.

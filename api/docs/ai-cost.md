# AI cost management (KAN-396)

Every billable AI provider request is recorded, priced at public list prices and shown to the Admin. Nothing is
ever blocked on cost: the only effect of the threshold is an alert.

Each environment records and shows its own database only. Keep staging and local development on their own provider
resources, or their usage will make this environment's figures lower than the provider's bill.

## What is recorded

| Provider path | Meters | Notes |
| --- | --- | --- |
| Chat (Azure Foundry, Groq, Gemini, Cloudflare, Bedrock, OpenRouter) | input, cached input, output tokens | one row per attempt, so retries and fallbacks show |
| Clef | input tokens | output is not billed |
| Azure Speech STT | audio seconds | includes the preflight speech check; a reply with no speech is still billed |
| Azure Speech TTS | characters, voice tier `neural` or `neural-hd` | one row per attempt; a cached turn makes no call |
| Azure Content Understanding | video seconds, contextualization tokens, model tokens per deployment | one row per analysis, closed by the poll that finishes it |

A row holds provider, model, task, interview ID, status, times and quantities. Never a prompt, transcript, media,
key or provider error body. A provider call waits at most 200 ms for a ledger write; a slower one finishes in the
background within 1 s. A failed write is logged (`aiusage.write`), never passed to the caller.

| Outcome | Status | Cost |
| --- | --- | --- |
| Usage reported, even if the reply was then rejected | `succeeded` | priced |
| HTTP 4xx, 429 included | `failed` | 0 |
| Timeout, network error, 408, 5xx, unreadable reply | `unknown` | not known |
| Reply without usage | `missing_usage` | not known |
| Sent and not answered for 15 minutes (video: 24 hours) | reads as `unknown` | not known |

A priced meter with no price rate leaves the call's cost empty ("unpriced"), never 0. Cached input without a
price of its own is charged as input.

## Operating it

All routes are under `/admin/ai-costs` (Admin only, see Swagger).

- **Threshold:** `PUT /threshold {"usd":"50"}`; `{"usd":null}` turns alerts off. One alert per UTC month and
  amount, raised by the call that reaches it, or at once when saved above the month's total.
- **Prices:** `POST /prices` adds a version (`usd` per `unit_size` units from `effective_from`). It prices calls
  that had no price and never changes priced ones. Migration `000045` seeds list prices as of 2026-12-10; check
  Azure's against your deployment type (Data Zone is 10-20% above the seeded Global Standard).
- **Mistyped price:** add the right version with the same `effective_from`, then
  `POST /prices/recalculate {"from":"2026-12-01","provider":"groq"}`. The run is recorded, and an alert that no
  longer holds is withdrawn so a real crossing can raise it again.
- **Exchange rate:** `POST /fx-rates`. Each call converts at the rate in force when it was sent; without one the
  VND figures are empty. No rate is seeded.
- **Free quotas:** `PUT /quotas`. Azure Speech F0 is seeded (18,000 audio seconds and 500,000 characters a
  month). The used figure counts this environment only.
- **Reconciliation:** `POST /reconciliations` stores what a bill says. A range shows a reconciled amount only when
  records marked `environment_only` cover every day of it for every provider that cost something.
- **Forecast:** today's spend (from 00:00 UTC) projected over the rest of the month. With calls of unknown cost
  today it is a lower bound; with an unpriced call today there is none.

## Limits

- Figures are list-price estimates, not the invoice: free tiers, credits and contract discounts are not applied.
- Bedrock and OpenRouter are recorded but have no seeded price.
- Cloudflare Neurons are not recorded, so there is no Neuron quota.
- A report aggregates at most 200,000 calls and a CSV 50,000; ranges are at most 366 days.

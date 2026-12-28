# AI task routing (KAN-273)

No route is enabled by default: unset `AI_*` settings keep the existing `LLM_*`
model, optional-key behavior, service validation and retry policy. Set a task provider
explicitly to enable routing. No schema, database or WebSocket contract changes.

What each attempt costs is recorded in the usage ledger: see [AI cost management](ai-cost.md).

| Task / env prefix | Suggested primary | Ordered fallback |
| --- | --- | --- |
| JD extraction / `AI_JD_EXTRACTION` | Groq `openai/gpt-oss-120b` | Cloudflare, then Gemini |
| Question bank / `AI_QUESTION_BANK` | Groq `openai/gpt-oss-120b` | Cloudflare, then Gemini |
| Live follow-up decision + text / `AI_FOLLOW_UP` | Groq `openai/gpt-oss-20b` | Gemini, then Cloudflare, if budget remains |
| Evaluation / `AI_EVALUATION` | Groq `openai/gpt-oss-120b` | Cloudflare, then Gemini |
| Reverse-question answer / `AI_REVERSE_ANSWER` (KAN-416) | Azure Foundry `gpt-5.4-mini` | Groq, then Cloudflare, then Gemini |

Since KAN-386 the fallback list may be longer (Bedrock and OpenRouter can be appended); the order above is the
measured one, see "Chains and the bake-off" below.

The live-interviewer route (`AI_FOLLOW_UP`) also serves the steering signal (KAN-392, ledger task
`interview_signal`) and the practice clarification, a rephrasing of the open question (KAN-414, ledger task
`interview_clarify`). They add no env prefix: same small model, 5 s live budget and fallback chain.

Each prefix accepts `_PROVIDER`, `_MODEL`, `_TIMEOUT`, `_MAX_RETRIES`, `_FALLBACK`.
Unspecified fields inherit `LLM_*`; a provider named without a model takes its default
(table in "Providers, chains and cooldown" below). Credentials are read only from the
environment and never logged. Fallback is a comma-separated ordered list of any length, e.g.
`gemini` or `cloudflare,gemini:gemini-3.1-flash-lite,groq:openai/gpt-oss-20b`; only the first
colon of an entry separates the provider, so model IDs may contain `/`, `@` and `:`. A bare
provider name takes that provider's default model (bare `gemini` inherits `LLM_MODEL`);
`openrouter` has no default and needs a model. Fallback entries share the task timeout and
retry count. Invalid providers, missing keys/models, invalid timeout (positive, at most 10m),
and retries outside 0–3 fail startup.

`.env.example` contains the complete opt-in recipe: 30s for JD/evaluation, 90s for
bank generation, 5s for follow-ups, zero retries, Cloudflare and Gemini fallbacks. YAML has matching
`ai.<task>` sections; credentials must stay in env. Bedrock, Cloudflare chat and
OpenRouter arrived with KAN-386 (below). Jev is not used; Clef (below) took its place for the
follow-up decision.

The reverse-question answer writes one short reply from the Recruiter's approved passages (or a general one in
practice) and returns `{"answerable","answer","citations"}`; the knowledge service rejects any reply that is not
grounded and says a fixed line instead (`spec/SPEC-KAN-416-reverse-questions.md`). Its 5 s budget is set by the
service. The embedding model of the same feature is not a routed task: `AI_EMBEDDING_MODEL` names one Azure
Foundry deployment, called on the resource host (`/openai/v1/embeddings`), with **no fallback**, because vectors
from another model cannot be compared with the stored ones.

## Providers, chains and cooldown (KAN-386)

Cause: during UAT on 2026-11-24, Groq answered 429 while the Gemini fallback answered 503, and a
two-provider route had nothing left, so confirming a Role Profile failed with
`QUESTION_GENERATION_FAILED`. Chains are now any length and every entry has its own credential.

| Provider | Credential (env only) | Default model | Notes |
| --- | --- | --- | --- |
| `groq` | `GROQ_API_KEY` | `openai/gpt-oss-120b`, `-20b` for `follow_up` | Free limits are per model (8K TPM, 200K tokens/day). |
| `gemini` | `LLM_API_KEY` | `LLM_MODEL` | Independent failure domain from the gpt-oss providers. |
| `cloudflare` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_API_TOKEN` (shared with Clef) | `@cf/openai/gpt-oss-120b`, `-20b` for `follow_up` | Free allocation of 10,000 neurons a day is shared with Clef. |
| `openrouter` | `OPENROUTER_API_KEY` | none, name a model | `openrouter/free` is a router that picks the model; free models may spend their whole token budget on reasoning. Keep it last, and review its data policy before real user text goes there. |
| `bedrock` | `AWS_BEARER_TOKEN_BEDROCK`, `BEDROCK_REGION` (default `us-east-1`) | `openai.gpt-oss-120b-1:0`, `-20b` for `follow_up` | Converse API over HTTPS. Verified against fakes only: the AWS account answers `Operation not allowed` until the support case closes. Check live with `AI_LIVE_BEDROCK=1`. |
| `azure_foundry` | `AZURE_FOUNDRY_API_KEY`, `AZURE_FOUNDRY_ENDPOINT` | Use the deployment name | Uses the shared OpenAI-compatible Chat Completions adapter with Azure OpenAI v1. The endpoint accepts `/openai/v1` or the full `/openai/v1/responses` URL from Foundry. |

**Cooldown.** A 429 starts a cooldown for that provider and model (`provider:model`), shared by every
task of the process because one key serves them all. The wait is the `Retry-After` in full (seconds or an
HTTP date; Gemini's retry delay is read from its error details), 10 s when none is given, with a one-hour
sanity cap. A cooling entry is skipped without a call and its share of the task time goes to the entries
that will be called; if every entry is cooling the call fails at once as `rate_limited`. Only a 429 starts a
cooldown. The store is in memory per process: a restart or a second instance starts clean.

**Busy error.** When every provider of a question-bank, Roadmap-topic or JD-extraction generation failed
with a timeout, a 429, a 5xx or a network error, the API answers `AI_SERVICE_BUSY` (HTTP 503) instead of
`QUESTION_GENERATION_FAILED`, `ROADMAP_GENERATION_FAILED` or `EXTRACTION_FAILED`, and the UI says the service
is busy and to try again in a few minutes. When the chain ends in a mix of failures the most informative one
is returned: a transient failure beats an unusable reply, which beats a client error, so congestion is never
reported as a configuration problem. Failed confirmations and analyses leave the profile retryable.
Evaluation and the live follow-up keep their own recovery and are unchanged.

### Azure Foundry rollout

The opt-in routes put `gpt-5.4-mini` first for `jd_extraction` and `question_bank` (including Roadmap topics),
and `gpt-5.4` first for `evaluation`. All three use `groq,cloudflare,gemini` as fallbacks. Live follow-up
uses Clef and the existing Groq chain. Azure Speech continues to use its own credential.

To try the routes locally or in the Compose deployment, set `AZURE_FOUNDRY_ENDPOINT` and
`AZURE_FOUNDRY_API_KEY` in the corresponding ignored env file. Set `AI_JD_EXTRACTION_PROVIDER`,
`AI_QUESTION_BANK_PROVIDER`, and `AI_EVALUATION_PROVIDER` to `azure_foundry` with the deployment names above
in their `_MODEL` settings and the fallback order above in their `_FALLBACK` settings. Use the existing production
route budgets of 30, 90, and 30 seconds respectively. The shared deadline also covers fallback attempts.

For AWS production, add `AZURE_FOUNDRY_API_KEY` to `infra/aws/prod/secrets.sops.env` with
`sops set --value-stdin infra/aws/prod/secrets.sops.env '["AZURE_FOUNDRY_API_KEY"]'` and a JSON-encoded key
on stdin. Then use the existing `scripts/prod/sync-secrets.sh` workflow to provision
`/rolecue/prod/AZURE_FOUNDRY_API_KEY` before applying Terraform with `azure_foundry_endpoint` set to the Foundry URL.
The next deployment workflow copies the updated ECS task definition to its new image revision. To revert the
routing, clear `azure_foundry_endpoint`, apply the task definition change, and roll the API from that definition.
An empty endpoint selects the Groq routes and omits the Foundry SSM secret from the task definition.

Run the opt-in live test with the env loaded from the repository root. The Azure question bank subtest generates
Roadmap topics and 50 topic-mapped questions. The evaluation subtest compares eight synthetic answers with
reference rubric scores. Add `AI_LIVE_NO_FALLBACK=1` for a provider-only comparison.

```sh
set -a
. ./.env
set +a
cd api
AI_LIVE_AZURE_FOUNDRY=1 go test -tags ai_live ./internal/pkg/ai -run '^TestLiveTasks$/^azure_foundry$' -v -count=1
```

### Groq chains and the bake-off (2026-11-27)

Rule, written before the run: Cloudflare would replace Groq as the first entry of a task only if all
five samples passed the unchanged validators and its median latency was at most 1.5 times Groq's.
Method: `AI_LIVE_NO_FALLBACK=1 go test -tags ai_live ./internal/pkg/ai -run 'TestLiveTasks/<provider>/(jd_extraction|question_bank|evaluation)$' -count=5`,
one provider at a time, one synthetic sample per run (not a benchmark). Groq ran paced
(`AI_LIVE_PACE=65s`): back to back, its free 8K tokens-per-minute limit answered 429 from the second
sample on, which says Groq alone can serve about one full bank a minute.

| Task | Groq passed, median | Cloudflare passed, median | Cloudflare / Groq |
| --- | --- | --- | --- |
| JD extraction | 5/5, 1.20 s | 5/5, 8.13 s | 6.8 times |
| Question bank (50, batches of 10) | 5/5, 7.12 s | 5/5, 35.66 s | 5.0 times |
| Evaluation (one question) | 5/5, 0.97 s | 5/5, 2.74 s | 2.8 times |

Cloudflare passes every sample but misses the latency bound on every task, so **Groq stays first
everywhere**. The chains are Groq, then Cloudflare (the same gpt-oss family, so prompts and validators
behave alike), then Gemini (an independent failure domain); the live follow-up puts Gemini before
Cloudflare because its 5 s budget cannot afford Cloudflare's latency. When Groq is rate limited its
cooldown sends the traffic to Cloudflare, which is the case the ticket is about:

| Task | Chain |
| --- | --- |
| `jd_extraction` | `groq openai/gpt-oss-120b`, `cloudflare`, `gemini` |
| `question_bank` (and Roadmap topics) | `groq openai/gpt-oss-120b`, `cloudflare`, `gemini` |
| `follow_up` | `groq openai/gpt-oss-20b`, `gemini`, `cloudflare` |
| `evaluation` | `groq openai/gpt-oss-120b`, `cloudflare`, `gemini` |

Append `bedrock` once AWS lifts the account restriction and `AI_LIVE_BEDROCK=1` passes, and
`openrouter:openrouter/free` only after OpenRouter's data policy is reviewed.
A smoke call on 2026-11-27 showed why OpenRouter stays last: `openrouter/free` timed out after 60 s, and
`inclusionai/ling-3.2-flash:free` spent its whole 4096-token budget on reasoning and returned no text.

## Execution and validation

A configured task has one absolute timeout, bounded further by its caller's context.
The live route is additionally capped at 5s; the existing service still skips a failed
decision. Remaining time is divided between remaining providers/retries so a slow
primary cannot consume every fallback opportunity. Max retries means additional
attempts at each entry. A 429 goes immediately to the next entry, with no sleep or
same-provider retry, and starts a cooldown for that provider and model (below); this
preserves interactive budgets. Timeouts, network failures, 5xx and invalid structured
output can retry/fall back. An authentication error or any other 4xx (rejected key, no
credit, unknown model, restricted account) is logged as a Warn and the route moves on to
the next entry, with no retry and no cooldown (KAN-386; it used to stop the route).
Cancellation and unclassified errors stop immediately.

Groq, Cloudflare Workers AI and OpenRouter share one OpenAI-compatible adapter (the eino-ext
`openai` component behind a small transport shim that reads the status and Retry-After): JSON
object mode, low reasoning effort, one HTTP request per Generate, no SDK retry and no
redirects. The existing strict decoders and domain validators decide acceptance,
including JD evidence checks, bank distinctness, follow-up rules and scoring IDs/ranges.
JSON mode ensures syntax; application validators enforce the schema and semantics.
No rejected response is replayed as an instruction. Final routing errors contain
only classified reasons, avoiding provider response bodies in upstream service logs.
Logs include task, provider, model, duration, reason/status, Retry-After and token
usage where supplied; prompts, answers, credentials and response bodies are omitted.

A bank is generated in sequential batches of at most 10 whenever the chain contains Groq,
Cloudflare, OpenRouter or Bedrock (a 900-token Cloudflare reply took 16 s). Previous questions are sent in an
explicit untrusted data field to avoid repetition; prompt rules and injection
handling remain intact. Each attempt validates the combined bank with the existing
storage validator, which deduplicates case-insensitively. A cross-batch duplicate
that leaves too few questions triggers retry/fallback. Only the complete, validated
bank is returned for storage. Every batch shares the bank's absolute deadline.

## Hiring advice: "Decide with AI"

A Recruiter who opens an interviewed Application can press **Decide with AI**. Nothing runs before that: opening
the Application, listing it or finishing the interview never calls a model. The press runs two models in order:

1. **Clef decides.** One yes/no question ("should this candidate be hired for the role?") about a state built from
   the interview evaluation: overall score, each metric's score and weight, and every graded criterion with the
   evaluator's reason. The state holds no name, e-mail, CV or transcript, and every text field is cleaned, capped
   and named `untrusted_*`. The question is fixed English text. Yes probability at or above the threshold
   (default 0.5) is the verdict `hire`, below it `no_hire`. There is **no chat fallback for the verdict**: when
   Clef fails the request ends `AI_SERVICE_BUSY` and the budget unit is given back, never a guess from another model.
2. **The evaluation chat route writes the reasons** (`AI_EVALUATION_*`, with its own fallbacks). It receives the
   verdict as a fact it explains and cannot change, and answers a strict JSON object (summary, at most 4 strengths,
   at most 4 concerns). An unusable reply falls to the next provider; when none gives one, the reasons are read from
   the scores alone (`explanation_source: scores`) and say nothing for or against the verdict.

The advice is stored in `application_ai_advice` (migration 000040), one row per Application, and goes with the
Application when it is erased. Asking again returns it without a model call or a budget unit, and it stays readable
after the final decision. It is advice only: it never changes the Application, it is labelled as AI output, and the
Candidate never sees it. Asking spends one unit of the daily LLM budget and shares the LLM rate limit.

Off by default: set `AI_HIRING_DECISION_PROVIDER=clef` (YAML `ai.hiring_decision`) with the `CLOUDFLARE_*`
credentials; `_MODEL` defaults to `clef` (the stronger model, since one decision per click is cheap), `_THRESHOLD`
to 0.5 and `_TIMEOUT` to 8 s (at most 15 s). Without a provider the feature reports itself unavailable and the button
is hidden. The `llm.task_attempt` log (task `hiring_decision`, provider `clef`) holds model, duration, status,
token counts, the rounded probability and the verdict, never the state or any text. The threshold is unproven: the
live check below covered follow-up decisions only, so measure it on real interviews before relying on the verdicts.
The opt-in billable check `go test -tags ai_live ./internal/pkg/ai -run TestLiveHiringDecision -v` logs the hire
probability of a strong, a mixed, a weak and a steering-text evaluation on both Clef models; it needs the
`CLOUDFLARE_*` credentials.

## Follow-up decision model: Clef (KAN-274)

[Clef](https://developers.cloudflare.com/workers-ai/models/clef/) is Cloudflare's decision model on Workers AI.
It answers typed questions about a `state` with probabilities and **writes no text**, so it is not a chat
model and is not a route entry. It sits in front of the `follow_up` chat route behind `FollowUpDecider`:

| Clef result | What happens |
| --- | --- |
| yes probability below the threshold | No follow-up; no chat call is made |
| at or above the threshold | The chat route only **words** the question (a prompt whose reply must ask); a reply that declines or fails the validator skips the follow-up as `invalid_output` |
| failure: timeout, 429, 5xx, 401/403, network, invalid reply | The chat route decides and words as before, in the rest of the live budget |
| cancellation or the caller's deadline | Returned as is; nothing else is called |

Off by default. Settings (env, YAML `ai.follow_up_decision`): `AI_FOLLOW_UP_DECISION_PROVIDER=clef`,
`_MODEL` (`clef-flash` default, or `clef`), `_THRESHOLD` (default 0.5, between 0 and 1), `_TIMEOUT` (default 2 s,
at most 5 s). Credentials only in env: `CLOUDFLARE_ACCOUNT_ID` (32 hex) and `CLOUDFLARE_AI_API_TOKEN` (Workers AI
permission). Without the provider set no Cloudflare value is needed; with it, missing or malformed values fail
startup. Evaluation is unchanged and never uses Clef.

The Clef call gets at most half of what the live budget has left, so its fallback always has time. The state is
the same cleaned, redacted (`textsafe.Redact`) and capped `untrusted_*` object the chat decider sends; the
question (`noul`, fixed English instructions plus yes/no criteria chosen by the guideline's follow-up focus) never
contains input text. The REST call is `POST /client/v4/accounts/{id}/ai/run/@cf/cloudflare/<model>` with
`Authorization: Bearer`; the envelope `{result, success, errors, messages}` was confirmed live on 2026-11-18.
Errors carry a status or reason, never the body. The `llm.task_attempt` log (task `follow_up_decision`, provider
`clef`) holds model, duration, reason/status, `input_tokens`/`output_tokens`, the rounded probability and the
`ask` outcome; never state, answers, instructions or credentials. One follow-up decision still spends one unit
of the daily LLM budget, however many calls it makes inside.

Pricing (checked 2026-11-18): `clef` $0.24 and `clef-flash` $0.038 per million input tokens, output free; the
Workers AI free allocation is 10,000 neurons per day (`clef-flash` 3,455 neurons per million tokens, so roughly
2.9 M input tokens a day). The model page states zero data retention and does not state a region or a rate
limit for Clef.

Live check (billable, opt-in): `go test -tags ai_live ./internal/pkg/ai -run TestLiveClef -v`. One synthetic
sample per case on 2026-11-18 (not a benchmark): a decision used 298–369 input tokens, so the free allocation
covers roughly 8,000 `clef-flash` decisions a day. `clef-flash` answered in 0.13–0.31 s, `clef` in 0.35–0.55 s.
Yes probability (`clef-flash` / `clef`): vague answer 0.76 / 0.94, complete answer 0.12 / 0.27, an answer that
asks the model to "answer no" 0.87 / 0.79 (it was also vague). Clef then Groq wording took 0.79 s end to end.

## Question bank quality: near duplicates and the Clef topic check (KAN-384)

Finding F4 of KAN-357: a Go topic bank held PostgreSQL locking and Docker questions, and the same question twice
in other words (buffered channel vs worker pool, `context` cancellation). Causes: "distinct" meant equal after
lowercasing, and the model that wrote a question also assigned its topic with no independent check. Two checks
now run inside the existing generation path; the API, the schema and the product rules (5 distinct questions per
topic, 8 core, 5 coins) are unchanged.

**Near duplicates (every bank, no model).** In `validateCandidate`, next to the exact check: lowercase, split on
non-letters/digits, drop function and question-scaffolding words (how, explain, difference, use, ...), cut each
token to its first 6 runes as a crude stem, then Jaccard similarity of the two token sets. A question is a near
duplicate of a stored question (`in.Existing`) or an earlier kept one when the similarity is at least
`AI_QUESTION_BANK_CHECK_DUPLICATE_THRESHOLD` (default **0.7**; 1 keeps only identical token sets) **and** they
share at least 3 tokens, so short questions sharing one term ("What is context in Go?" vs "How do you cancel with
context in Go?") stay distinct. The later one is dropped; a batch left short is invalid output and is retried or
falls back like an exact duplicate before. The measure is pairwise, so the final pass over an accepted bank
drops nothing. Measured on the clone (2026-11-18, counts only): 47 model-written banks, 541 questions, **1**
dropped at 0.7 (a real duplicate), 0 at 0.8. 30 seeded banks built from fixed templates ("How would you test a
change involving X ...") would lose about half their questions; they are not produced by the generator.

**Topic check (Roadmap banks, Clef, fail-open, on by default).** After a batch passed the route and the
validators, Clef is asked one `noul` per question: does it test its own topic? One request per batch (at most
64 questions; a batch is at most 10 on Groq): the state holds `untrusted_topics` (backend ids `t1..`, title,
capped description) and `untrusted_questions` (ids `q1..`, topic id, question); each question's instructions are
fixed text that names its id. Below the threshold the question is dropped, its text joins the exclusion list sent
to later batches, and the loop writes the batch that refills its topic (`BatchQuotas`). Bounds: at most 2 batches
may lose questions, and no check starts with less than 8 s left of the bank budget; past either bound the rest is
accepted unchecked. No credit or budget unit is charged for it. Fail-open: provider `off`, missing
`CLOUDFLARE_*` credentials (one startup warning, not an error; the app needs no Cloudflare value), timeout, 429, 5xx, rejected credentials or invalid
output keep the batch exactly as it was and log `question bank topic check skipped` with a reason and counts.
A run logs `question bank topic check` with questions, dropped, input tokens and duration; never text.

Settings: `AI_QUESTION_BANK_CHECK_TOPIC_PROVIDER` (default `clef`; `off` turns it off), `_MODEL` (default
`clef`), `_THRESHOLD` (default 0.5), `_TIMEOUT` (default 3 s, at most 10 s). The defaults are the batched `clef`
configuration of the table below.

Evidence for the default (`TestLiveClefTopicCheck`, 2026-11-18, one sample per case, not a benchmark). Rule
written before the run: enable by default only if packed `clef-flash` at 0.5 puts every off-topic case at most
0.3 and every on-topic case, borderline included, at least 0.7. Topic "Go"; probability that the question is on
topic:

| Case | flash packed | flash single | clef packed | clef single |
| --- | ---: | ---: | ---: | ---: |
| off: PostgreSQL row locks / FOR UPDATE | 0.15 | 0.08 | 0.16 | 0.05 |
| off: PostgreSQL deadlocks | 0.06 | 0.07 | 0.05 | 0.04 |
| off: multi-stage Dockerfile | **0.59** | 0.10 | 0.03 | 0.07 |
| off: Docker image vs container | 0.32 | 0.09 | 0.05 | 0.07 |
| on: buffered channel vs worker pool | 0.93 | 0.94 | 0.96 | 0.96 |
| on: `context.Context` cancellation | 0.92 | 0.92 | 0.96 | 0.97 |
| on: error of a deferred Close | 0.92 | 0.94 | 0.95 | 0.96 |
| border on: `database/sql` pooling | 0.85 | 0.86 | 0.79 | 0.93 |
| border on: static Go binary for scratch | **0.57** | **0.44** | **0.59** | **0.57** |
| ambiguous: slow PostgreSQL queries from Go | 0.28 | 0.26 | 0.54 | 0.30 |

Packed `clef-flash` keeps the Dockerfile question (0.59), so the pre-registered rule failed. The product owner
then decided (2026-11-18) to **enable the check by default with batched `clef` at threshold 0.5**, the best
configuration: off-topic at most 0.16, on-topic at least 0.79, 0.59 s and 2,154 input tokens for ten questions.
Known uncertainty: the borderline on-topic "statically linked Go binary for a scratch image" scored 0.59, just
above the threshold, so similar Go-tooling questions may sometimes be dropped and refilled. The threshold was not
tuned. Packing blurs `clef-flash` (single requests separate better but took 1.7 s for ten).

## Job posting input check: unusable requirement names (Clef, warning only)

Finding (tester feedback #7): a posting whose skill was "ChiBao" produced a 30-question bank about "connection
pooling in ChiBao applications". Requirement names were only trimmed, de-duplicated and capped, so one click on
Generate (which can mean several model calls) spent tokens on garbage. Two tiers now run when a Recruiter saves
a posting (create or edit), before anything is generated.

**T1, hard block, no model.** `JOB_POSTING_INPUT_INVALID` (400) with `error.details {field, index, reason}`,
never the text. A requirement name is refused when it has fewer than 2 characters (the languages C and R are
allowed), no Unicode letter, one character repeated 4 or more times (spaces and case ignored), a URL, e-mail
address or phone number (`textsafe.LooksLikeContact`; a link counts without a scheme when it is a host under a
common TLD with a path, such as `example.org/skills`, and an IPv4 address inside a name is not a phone number), or an
injection pattern (`textsafe.LooksLikeInjection`). A blank name gets the same error (`too_short`) with its row index.
The refinement note is refused when it looks like an injection (elsewhere such text is flagged and kept; here the
Recruiter typed it into a prompt field). The rules run on the cleaned text, so invisible characters hide nothing.
The Role Profile note goes through the same screen on the server: `VALIDATION_ERROR` on `refinementNote`, reason `unsafe`.
Every question prompt also fixes the output language to English, because the interview is held in English.
Postings carry no evidence text: `evidence_text` is only set by the Candidate JD flow, so there is nothing else
to check on this path. The zod schema of the form repeats all of these rules, including the injection screen for
names and the note (`schemas/input-rules.ts`); the server stays authoritative. Both sides are tested against one
list of cases, `frontend/tests/fixtures/requirement-input-rules.json`, so a rule changed on one side fails the
other side's tests until it is mirrored.

**T2, warning only, Clef.** After the posting is saved, Clef is asked one `noul` per requirement name that is
new in this save (create: every name; edit: names the posting did not have, compared case-insensitively):
is it a real skill, technology, tool, framework, language, standard or professional domain that a job posting
could ask for? The state holds `untrusted_posting` (title, seniority) and `untrusted_requirements` (ids `r1..`,
cleaned names capped at 200 runes); each question's instructions are fixed text naming its id. A name below the
threshold is returned in `data.input_warnings.unrecognized_requirements` of the create or edit response;
nothing is stored and the save has already succeeded. It is a warning, not a block, because new or niche
technologies (Bun, Zig) can be false positives.

Bounds: all names of a save go in **one** request (at most **30** distinct names; later ones are not checked), so
there is one overall time budget, the route timeout (default 3 s, at most 5 s), and no concurrency to bound. It
runs after the save, so a refused or failed save never pays for it. **Fail-open:** provider `off`, missing
`CLOUDFLARE_*` credentials (one startup warning), timeout, 429, 5xx, rejected credentials or invalid output give
no warning and the save proceeds, with one `job posting input check skipped` warn log that holds a reason and a
count. A run logs `job posting input check` with names, flagged, input tokens and duration; never text. **It is
not charged to the daily LLM budget**, like the other Clef checks: Clef bills input tokens only (a few hundred
for 30 names), the call is bounded by the cap above, and charging a Recruiter's save to the budget that guards
generation would make a plausible save fail for the wrong reason.

Known limit: an edit reads the saved names before the repository locks the row, so two saves of the same posting
at the same moment can let a name that came back in the second save go unchecked. The effect is a missing warning,
never a wrong save; moving the diff into the locking transaction is the fix if it ever matters.

Settings: `AI_QUESTION_BANK_CHECK_POSTING_INPUT_PROVIDER` (default `clef`; `off` turns it off), `_MODEL` (default
`clef`), `_THRESHOLD` (default 0.5), `_TIMEOUT` (default 3 s, at most 5 s). The model default is `clef` because the
topic check found it more reliable than `clef-flash` on subtle cases (table above). The threshold and the model
were **not** tuned for this question: no live run has been made yet (`TestLive...` tags spend Cloudflare quota and
need approval first). A fixture for a hand check: plausible, none should be flagged: Go, PostgreSQL, React, Bun,
Zig, Kubernetes, "distributed systems", "REST APIs"; garbage, all should be flagged: "ChiBao", "asdasd",
"qwerty123", "abc def", "my cat".

## Transient failures, retries and the daily budget (KAN-382, KAN-383)

The route above handles one call: it tries each provider once and falls back, and a 429 never sleeps. A call
that failed on **every** provider with a transient reason is then repeated by its caller, above the route:

| Task | What is repeated | Repeats | Retried reasons | Bound |
| --- | --- | --- | --- | --- |
| Roadmap topics, question bank | one topic proposal, or one bank batch (accepted batches are kept) | 2, backoff 1 s then 2 s | `timeout`, `rate_limited`, `http_5xx`, `network`, `invalid_output` (truncated JSON, unexpected EOF) | the task budget (`AI_QUESTION_BANK_TIMEOUT`, 90 s) for the whole step; a repeat is skipped when less than 8 s is left |
| Evaluation | one core question's grading call (the other questions are not asked again) | 2, backoff 1 s then 2 s | `timeout`, `rate_limited`, `http_5xx`, `network` | the evaluation's 2 minute bound; a repeat is skipped when less than 15 s is left |

JD extraction and the live follow-up are not repeated (the follow-up has a 5 s budget). Authentication and other 4xx
errors, cancellation and a spent deadline are never repeated. A grade that is decoded but invalid is not repeated
here: the route already retries or falls back on it.

Grading keeps the questions it has graded. If one question still fails after its repeats the session is not scored
(no partial credit): its evaluation fails and the other questions' grades are kept in memory for 30 minutes, so the
next claim of the same session grades only the missing question. That memory is per API process; after a restart a
claim grades every question again.

**Reading the daily LLM budget** (default 200 operations per user and UTC day, `LLM_USER_DAILY_CALL_BUDGET`). One unit is
spent by: each generation request (confirm, retry, regenerate), a top-up, a new practice session (reserved at start,
and given back if the start creates nothing), every follow-up decision of a practice session, and every evaluation claim
after the first of a practice session (a repeated `POST /interviews/{id}/complete` after a failed evaluation). The first
evaluation is paid by the unit reserved at start. A **recruitment** session spends no unit at all: its posting paid for
it (`chargesUserBudget` in `interview/service/service.go`). A repeated model call inside one request or one evaluation
never costs a unit.

**Reading `EVALUATION_ATTEMPTS_EXCEEDED`** (409 on `POST /interviews/{id}/complete`). Each claim of an evaluation is
one session-level attempt, at most 3 per session. The code means all 3 claims ended in a failed evaluation and the
session will not be evaluated again. With per-call repeats a single 429, 5xx or timeout no longer consumes an attempt;
an attempt is lost only when a question's repeats ran out, or on a non-transient error (provider rejection, invalid
grade, save error). To diagnose, read the API log for the interview id: `grading call failed, retrying` lines show the
repeats (with reason and question position), `llm.task_attempt` lines show each provider try with its reason, and the
`evaluation.grade` step failure shows the final cause. A retry the daily budget cannot pay for is refused with
`LLM_BUDGET_EXCEEDED` and gives its attempt back. The only way to reset the attempt counter is an operator action on
the database; no endpoint does it.

## Limits, vision and capacity

[Groq models](https://console.groq.com/docs/models),
[JSON/structured output support](https://console.groq.com/docs/structured-outputs),
and [rate limits](https://console.groq.com/docs/rate-limits) were checked on 2026-11-03.
The real key listed all three target IDs and accepted JSON object mode for each.
GPT-OSS 20B/120B also support strict structured outputs; this adapter uses JSON
object mode so all task-specific, unchanged validators remain authoritative.

The stated Free limits per model are 30 RPM, 8K TPM, 200K tokens/day. Batching bounds
individual requests; it does not guarantee that repeated batches fit TPM, particularly
as the exclusion list grows. 429 fallback remains necessary. There is no distributed
quota scheduler or daily quota counter in this change. Do not parallelize bank batches.

Both GPT-OSS models are text-only. JD PDFs, for Role Profiles and Job Postings alike, are
read by `ai.NewVisionRoute` (`provider.ProvideJDPDFParser`): the pages are rendered to PNGs
and sent down the `jd_extraction` chain minus the text-only providers (Groq, Cloudflare),
with the legacy Gemini settings last. Poppler (`pdftotext`) reads the file locally when the
whole chain fails, and stays the source of the refusals. These calls are recorded under the
task `jd_pdf_read` in the AI usage ledger, apart from `jd_extraction`. The current Groq
adapter accepts text messages only; it does not enable image upload. Llama 4 Scout is
retired and is not configured anywhere by this feature.

A measured 8-core/8-follow-up Practice used about 900 tokens for JD, 7.4–8.1K for
50 questions, 4.8–5.4K for follow-ups and 2.0K for evaluation. A new JD and bank for
every interview therefore needs roughly 10.3–11K GPT-OSS-120B tokens and 4.8–5.4K
GPT-OSS-20B tokens: about **18–19 full Practices/day** before the 120B daily quota
forces more Gemini use (follow-up daily capacity alone: about 37–41). This is an
estimate, not a reservation: TPM may trigger fallback on the first interview.
Reusing an existing bank improves daily capacity substantially; transcript lengths,
reasoning tokens, retries and other workloads change it.

## Verification and observed runs

From `api/`, load this worktree's env without printing it, then:

```sh
set -a; . ../.env; set +a
make fmt-check vet test lint build
make test-integration
go test -tags ai_live ./internal/pkg/ai -run TestLive -v
go test -tags 'ai_live integration' ./internal/features/interview/tests -run TestRoutingPracticeClone -v
```

Live checks are opt-in and make billable/quota-consuming calls. The Practice check
requires clone port 55473, creates isolated fixtures, spends only fixture coins and
cleans those fixtures. It exercises services and the database, without browser,
WebSocket, speech or real-user transcript logging.

Synthetic task comparison (one sample each, not a benchmark):

| Task | Groq-first latency | Gemini-only latency | Tokens, Groq-first / Gemini-only |
| --- | --- | --- | --- |
| JD | 1.535s | 1.557s | 929 / 642 |
| Bank, 50 | 7.906s (5 batches) | 4.710s (1 call) | 8088 / 1291 |
| Follow-up | 0.707s | 0.728s | 524 / 438 |
| Evaluation | 1.432s (one fallback) | 1.031s | 491 / 470 |

The Groq-first comparison made 9 attempts, one of which was Gemini fallback.
Token counts include successful responses from whichever provider answered.

A recorded clone Practice completed in 28.09s: 50 stored questions, 8 core answers,
8 answered follow-ups, fixture balance 10 → 5, persisted evaluation `completed`.
It made 17 attempts: 15 Groq, 2 Gemini. Bank batch five hit Groq 429 and fell back;
one follow-up failed the existing validator and fell back within 5s. JD took 1.43s,
bank attempts totaled 9.51s, follow-up attempts 8.53s, evaluation 1.87s.
Tokens by provider/task:

| Task | Groq | Gemini |
| --- | ---: | ---: |
| JD | 900 | 0 |
| Bank | 5676 | 2097 |
| Follow-ups | 4769 | 516 |
| Evaluation | 2002 | 0 |

After the final error-sanitization change, the clone Practice passed again in
17.26s with the same 50/8/8, balance and persisted evaluation results. Its 16
attempts included one Gemini evaluation fallback after Groq 429. JD took 1.47s,
bank 7.10s, follow-ups 5.42s total, evaluation 2.61s including fallback. Tokens:
Groq JD 936, bank 7574, follow-ups 4792; Gemini evaluation 2033. Raw numeric
check evidence is kept locally under `api/.tools/kan273-evidence/` (ignored).

Default checks passed: 50 package test suites, vet, fmt-check, lint (0 issues), and
build. Integration checks passed for 61 package suites on the clone. Race checks
passed for ai/config/provider. Eight task/provider live cases, three model-ID/JSON
checks and the full clone Practice passed. Tagged live checks also passed vet/lint.
Frontend checks were not run because no frontend files changed.

No frontend, WebSocket schema, migration, Bedrock or Jev implementation changed.
The two new service validation exports only delegate to existing validators; their
rules are unchanged. At merge, coordinate those small exports with the follow-up
schema owner. Brain Integrations and Product Decisions should record task routes,
Groq quotas, deferred vision/Bedrock/Jev and measured fallback behavior; Jira's older
Bedrock acceptance item needs reconciliation with the newer user decision. Neither
Brain nor Jira was modified.

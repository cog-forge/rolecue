# AI video analysis of a recruitment recording

A Recruiter can ask an AI analyzer to watch the recording of an interviewed Application and list what it sees: a
phone, paper notes, the Candidate leaving the frame and so on. The result is a summary and a list of observed
events with their time in the video, shown beside the recording; pressing an event moves the video there.

It is **on demand** (nothing runs until the Recruiter presses "Analyze recording"), **for the Recruiter only**
(the Candidate never sees it) and **observations, not a verdict**: the events describe what is visible and never
change an Application. The analyzer's own instructions say the same, and so does the screen.

## Flow

```
Recruiter presses Analyze
  POST /job-postings/{id}/applications/{applicationId}/video-analysis      -> row "queued", answers at once
System Handler job videoanalysis.process (every 10 s)
  queued  -> read link of the recording (1 h) -> POST :analyze at the analyzer -> row "running" + operation
  running -> GET the operation until Succeeded / Failed / out of time        -> row "succeeded" / "failed"
Recruiter's screen polls GET .../video-analysis every 5 s while queued or running
```

The analyzer is an Azure Content Understanding analyzer (`prebuilt-video` base, one completion model) that returns
`Summary` and `Events[EventType, StartTimeMs, EndTimeMs, Description, Evidence]`. EventType is one of
PHONE_USAGE, DOCUMENT_USAGE, PARTICIPANT_ABSENT, EXTERNAL_INTERACTION, CAMERA_OBSTRUCTED, LOOKING_AWAY (anything
else is stored as OTHER). Times are milliseconds from the start of the video, or null when the model could not tell.

The recording is the WebM or MP4 the Candidate's browser uploaded (`api/docs` interview recording). The analyzer
accepts the browser's WebM directly (checked 2026-12-07 with a real 3 minute recording, 640x480 VP8/Opus).

## Rules

| Rule | Where |
| --- | --- |
| Only the Recruiter who owns the posting; anyone else gets 404 | `service.Get`, `service.Request` |
| The interview must be completed with a `ready` recording (`VIDEO_ANALYSIS_NO_RECORDING`) | `service.Request` |
| One analysis per Application; asking again returns it. A failed one can be asked for again, 3 attempts in all (`VIDEO_ANALYSIS_ATTEMPTS_EXCEEDED`) | `QueueVideoAnalysis` SQL |
| Nothing retries on its own after a failure; a Recruiter's click starts the next attempt | job |
| A request that cannot start within 15 minutes, or an analysis that runs longer than `VIDEO_ANALYSIS_TIMEOUT` (default 90 minutes), is failed with a reason (`recording`, `provider`, `timeout`) | `service.Process` |
| Reading a **succeeded** analysis is written to the Recruiter access audit as `video_analysis_view`, like a recording or transcript read; if the audit row cannot be written, nothing is returned | `service.Get` |
| The analysis is deleted in the same statement that clears a purged recording (90 days after the final decision) | `ClearDeletedRecording` SQL |
| `POST` shares the expensive rate limit | router |

## Security and privacy

- The API key is sent only to the configured endpoint. Redirects are not followed, and an operation address that is
  not under the endpoint is refused before the key is sent (`contentunderstanding.Client.checkOperation`), so a
  stored or forged value cannot send the key elsewhere.
- The read link of the recording is a presigned GET, valid one hour, issued after the same checks as a Recruiter's
  read (ready, ETag unchanged, known media type). It is never stored, logged or returned. Provider error text is
  never kept: only the provider's short error code is logged.
- Model text is untrusted: it is cleaned of control and invisible characters, capped, ordered, and times that make
  no sense (negative, past two hours, end before start) are dropped before anything is stored. The UI renders it as
  text.
- The recording leaves the platform for the analyzer (Azure, processing location "geography"; face blurring is on
  in the analyzer). The recording disclosure the Candidate accepts should say so; this is a content change for the
  team, not a code one.

## Settings

| Variable | Meaning | Default |
| --- | --- | --- |
| `AZURE_CU_ENDPOINT` | Resource URL, `https://NAME.services.ai.azure.com` | empty (feature off) |
| `AZURE_CU_API_KEY` | Resource key, env only | empty (feature off) |
| `AZURE_CU_ANALYZER_ID` | Analyzer | `rolecue_video_analysis_v1` |
| `AZURE_CU_API_VERSION` | REST API version | `2025-11-01` |
| `VIDEO_ANALYSIS_TIMEOUT` | How long a started analysis may run (5m to 6h) | `90m` |
| `JOBS_VIDEO_ANALYSIS_ENABLED` / `_INTERVAL` | The job (needs `JOBS_ENABLED`) | `true` / `10s` |

An endpoint without a key (or the reverse) stops the API at startup with a clear message. With neither set the
feature is off: `GET` reports `available: false`, the screen shows no panel, `POST` answers
`VIDEO_ANALYSIS_UNAVAILABLE`, and the job does not run.

### AWS production

```sh
# 1. the key (JSON encoded on stdin), then copy it to SSM
sops set --value-stdin infra/aws/prod/secrets.sops.env '["AZURE_CU_API_KEY"]'
AWS_PROFILE=rolecue-prod scripts/prod/sync-secrets.sh
# 2. the endpoint (the repo is public, so it lives in ops.sops.env like the Foundry endpoint)
sops set --value-stdin infra/aws/prod/ops.sops.env '["TF_VAR_azure_cu_endpoint"]'
# 3. plan and apply infra/aws/prod; the next deploy rolls the task definition
```

Self-host: set `AZURE_CU_ENDPOINT` and `AZURE_CU_API_KEY` (and optionally the other two) in the deploy env; the
GitHub deploy takes them from the `AZURE_CU_*` variables and secret.

## Cost and speed (measured 2026-12-07 on a 3 minute recording)

| | Measured | 30 minute interview (extrapolated) |
| --- | --- | --- |
| Analyzer time | 85 to 96 s for 188 to 191 s of video | about 13 minutes |
| Contextualization tokens | 52,500 (1,000,000 per hour of video) | about 500,000 |
| Completion model tokens | 27,900 input, 1,600 to 1,800 output | about 266,000 input, 15,000 output |

Rates are in the Azure pricing pages and the analyzer's own deployment; a 30 minute recording has not been run.
What is billed is stored per analysis in `application_video_analyses.usage` and logged at `video analysis finished`.

## Limits worth knowing

- One frame per second is sampled and scaled to 512x512, so a small phone or a sheet of paper can be missed, and
  a hand at the ear can be called "looking away". That is why the result is labelled as observations to review.
- The model is not deterministic: the same recording can give a slightly different list.
- Analysis has no progress percentage; the screen only shows queued, running, then the result.

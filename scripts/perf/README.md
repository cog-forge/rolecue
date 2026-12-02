# N-1 and N-2 performance benchmark

The main run uses 20 configured virtual users for five minutes. Each VU signs in once as a distinct verified Candidate and keeps its Better Auth cookie across iterations. The workload reads `GET /profile`, `GET /interviews`, and `GET /interviews/:id/report`, with 1.0–1.4 seconds of think time after each loop. The only POST is the email sign-in. The API calls use the direct API origin, matching the browser and deployment architecture.

N-1 measures `p(95) < 3000 ms` separately for login, profile, history, and report. Login p95 uses the 20 paced sign-in samples. N-2 measures an unexpected failure rate below 1% across all four groups. Each read must return HTTP 200 and the expected data for that Candidate. This workload has no expected refusals. The summary prints the sample count and p95 for each route and the total failure rate. A login 429 aborts the run with a diagnostic.

Better Auth permits five email sign-ins per bucket and resets the bucket after 60 seconds since its last accepted request. The full run spaces the five sign-ins within each of four batches by 4 seconds, then allows a 63-second idle gap. The last VU logs in at about second 253. The app's proxy setup can cause multiple visitors to share one bucket. An authorized benchmark needs a quiet sign-in window for that bucket, including the 60 seconds before the first request. Every VU uses the runner's actual network address.

## Seed the dataset

Install the dependencies from `auth/bun.lock` before running the seed. Supply the migrated target `DATABASE_URL`, a benchmark-only `NFR_SEED_EMAIL_DOMAIN`, a lowercase `NFR_SEED_NAMESPACE`, and a secret `NFR_SEED_PASSWORD` of 12–128 characters. Load the password from a secure source into the environment. Keep the same values for a repeat seed. From the repository root:

```sh
bun scripts/perf/seed-n1.mjs
```

The seed uses the credential-account shape and `better-auth/crypto` scrypt helper used by the UAT seed. A single transaction creates 20 verified onboarded Candidates and one completed practice report each. A repeat uses the same IDs, verifies the existing fixtures and credential, and leaves their data intact. It does not delete records. The JSON manifest defaults to `scripts/perf/.nfr-accounts.json`, has mode `0600`, and is Git-ignored. Set `ACCOUNTS_FILE` to choose another output path. Keep the manifest and any copies out of commits and shared logs.

## Local dry run

Start the local API on 8710 and auth behind Caddy on 3810. The dry run uses the first five accounts with one sign-in every 5 seconds, for 30 seconds total. Wait for the local sign-in bucket to be idle for 60 seconds before repeating the dry run or after manual sign-ins from the runner.

```sh
docker pull grafana/k6:1.5.0
docker run --rm --network host --user "$(id -u):$(id -g)" \
  --volume "$PWD/scripts/perf:/perf:ro" grafana/k6:1.5.0 run --quiet \
  --env DRY_RUN=1 --env BASE_URL=http://localhost:3810 \
  --env API_BASE_URL=http://localhost:8710 --env ACCOUNTS_FILE=/perf/.nfr-accounts.json \
  /perf/k6-n1-n2.js
```

## Coordinator run

Use the seed on the authorized benchmark database and confirm the shared auth cookie covers the app and API origins. Use only the approved target and window. Set `BASE_URL` and `API_BASE_URL` to the target origins and adapt `ACCOUNTS_FILE` to the manifest's path inside the mount. Leaving `DRY_RUN` unset selects five minutes and 20 VUs:

```sh
docker run --rm --network host --user "$(id -u):$(id -g)" \
  --volume "$PWD/scripts/perf:/perf:ro" grafana/k6:1.5.0 run --quiet \
  --env BASE_URL="$BASE_URL" --env API_BASE_URL="$API_BASE_URL" \
  --env ACCOUNTS_FILE=/perf/.nfr-accounts.json /perf/k6-n1-n2.js
```

An omitted `BASE_URL` uses the local Caddy origin. Its paired API default is `http://localhost:8710`. A different app origin requires an explicit API origin. The dry run verifies wiring and dataset quality. Report the full run separately against the commitment threshold and concurrency.

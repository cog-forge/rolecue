<p align="center"><img src="frontend/public/rolecue-logo.svg" alt="RoleCue logo" width="96" height="96"></p>

<h1 align="center">RoleCue</h1>

<p align="center">AI-supported technical interview practice, with a moderated recruitment board.</p>

<p align="center">
  <a href="https://github.com/cog-forge/rolecue/actions/workflows/ci.yml"><img src="https://github.com/cog-forge/rolecue/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <a href="https://rolecue.dorriss.com"><img src="https://img.shields.io/badge/demo-rolecue.dorriss.com-informational" alt="Live demo"></a>
  <img src="https://img.shields.io/badge/version-v1.0.0-orange" alt="Version v1.0.0">
</p>

RoleCue helps candidates prepare for a technical interview from a job description, practise with a spoken AI interviewer, and review evidence-based feedback. Recruiters publish moderated job postings, configure interview questions and scoring rubrics, and evaluate completed applications. Administrators handle moderation, accounts, interview operations and financial reporting.

> [!NOTE]
> RoleCue is a university capstone project (SEP490, FPT University Ho Chi Minh City). It runs in production on AWS, but it has not been operated at scale. See [Status and known limitations](#status-and-known-limitations).

<p align="center"><img src="docs/assets/readme/candidate-dashboard.png" alt="The Candidate dashboard: target job descriptions, practice activity, applications and coin balance (demo data)" width="900"></p>

## Table of contents

- [The problem](#the-problem)
- [About](#about)
- [Key features](#key-features)
- [Status and known limitations](#status-and-known-limitations)
- [Screenshots](#screenshots)
- [Built with](#built-with)
- [Architecture at a glance](#architecture-at-a-glance)
- [Quick start](#quick-start)
- [AWS production deployment](#aws-production-deployment)
- [Security and privacy model](#security-and-privacy-model)
- [Development](#development)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Team](#team)
- [License](#license)

## The problem

Practising for a technical interview is hard to do well alone. Generic question lists ignore the job a candidate is actually applying for. Mock interviews with a person do not scale and are rarely scored against a stated rubric. Recruiters, for their part, spend screening time on candidates whose answers they cannot compare, and they have no consistent way to see how an applicant answered the same questions as others.

RoleCue addresses both sides with one system. A candidate turns a real job description into a practice interview and receives scored feedback tied to what they said. A recruiter uses the same interview engine, with questions and weights they have reviewed, as a structured first screen. An administrator moderates what is published so that the board stays trustworthy.

AI output is treated as an aid, not an authority: question banks are reviewed by a person before use, and scores come with the answer evidence they were based on.

## About

RoleCue is a monorepo with three application services: a Go business API, a Better Auth service, and a Next.js frontend. They share one PostgreSQL database and run as containers locally (Docker Compose) and in production (AWS ECS on Fargate).

The product has three workspaces, each with its own navigation and permissions: Candidate, Recruiter and Administrator. The interface is available in English and Vietnamese. Interview questions, answers and AI feedback are in English only.

## Key features

| Workspace     | What it covers                                                                                                                                                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate     | Upload a job-description PDF or paste text, review the extracted requirements, configure a practice interview, answer spoken questions, and read the score report and history. Follow a learning roadmap per role profile. Browse approved vacancies and apply with a PDF CV. |
| Recruiter     | Prepare job postings, generate and edit question banks, set evaluation criteria and weights, choose the company interviewer, fund interview capacity with coins, review applications and recorded interviews, and record the final decision.                                  |
| Administrator | Moderate postings, lock or unlock accounts, oversee interview sessions, review the recruiter access audit, maintain interview behaviour guidelines and the voice catalog, and inspect payment transactions and revenue.                                                       |
| Shared        | Avatar studio and a Marketplace for 3D interviewer avatars (VRM), a coin wallet with PayOS top-up, transactional email, account data export and account deletion, optional two-factor authentication, and English and Vietnamese UI.                                          |

The interview room uses a 3D avatar and environment, and falls back to a 2D interviewer when no avatar is selected. Camera and microphone capture require explicit browser permission.

## Status and known limitations

This is a capstone project and should be read as one.

- **Capstone scope.** Built by a five-person student team within one semester. It has not been through an external security audit or a load test.
- **Production may be asleep.** To save cost, the AWS stack can be put to sleep between review windows: services are scaled to zero and the database is stopped. If <https://rolecue.dorriss.com> does not respond, that is the likely reason.
- **English-language interviews only.** The interface is bilingual, but questions, answers, speech recognition and feedback are English.
- **Desktop browsers only.** The interview room is not designed for phones. The 3D room needs WebGL2; without it the interviewer falls back to the 2D presentation.
- **Speech uses Azure.** Speech-to-text and text-to-speech are Azure AI Speech. Without Azure credentials, speech features do not work.
- **AI providers are best-effort.** Routing falls back across providers and can answer "service busy" when every provider is rate-limited or down. The free-tier limits of some providers are low.
- **Amazon Bedrock is wired but not enabled in production.** It is a supported provider in the code and is not in the production chains.

Some documents under [`docs/`](docs) record earlier plans or stages. Check their stated scope against the current source before relying on them.

## Screenshots

Screenshots use synthetic demo data.

| Interview setup: choose an interviewer                                                                                        | Interview report                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/readme/interview-setup.png" alt="Interview setup step for choosing a 2D or 3D interviewer" width="440"> | <img src="docs/assets/readme/interview-report.png" alt="Practice interview report with overall score and breakdown" width="440"> |

| Recruiter: question bank                                                                                                          | Candidate: job board                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/readme/recruiter-question-bank.png" alt="Recruiter question bank for a posting pending review" width="440"> | <img src="docs/assets/readme/job-board.png" alt="Candidate job board with posting details" width="440"> |

## Built with

| Layer              | Implementation                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend           | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui; TanStack Query, React Hook Form and Zod, Zustand                            |
| 3D and avatars     | Three.js, `@pixiv/three-vrm`, Avaturn avatar creator, optional Blender GLB-to-VRM conversion                                             |
| Business API       | Go 1.27, Gin, PostgreSQL via pgx and sqlc, Google Wire, Eino for model calls, OpenTelemetry                                              |
| Authentication     | Standalone Bun service running Better Auth 1.7; sessions stored in the shared PostgreSQL database                                        |
| AI text routing    | Groq, Cloudflare Workers AI, Google Gemini and Clef (follow-up decision), with ordered fallback; Amazon Bedrock and OpenRouter supported |
| Speech             | Azure AI Speech for speech-to-text and text-to-speech                                                                                    |
| Payments and email | PayOS (coin top-up), Resend                                                                                                              |
| Storage            | S3-compatible object storage (Amazon S3 in production)                                                                                   |
| Infrastructure     | Docker, Caddy (local), AWS (ECS Fargate, ALB, RDS, S3, ECR, SSM), Cloudflare DNS and proxy, Terraform, SOPS                              |
| Delivery           | GitHub Actions, GHCR images, GitHub OIDC to AWS                                                                                          |

AI task routing is described in [`api/docs/ai-routing.md`](api/docs/ai-routing.md): which provider answers which task, the order of fallback, and how rate limits are handled.

## Architecture at a glance

```text
api/          Go API, migrations (000001 to 000038), background jobs and integration tests
frontend/     Next.js application, shared UI, unit tests and Playwright tests
auth/         Better Auth runtime and authentication configuration
infra/aws/    Terraform for the AWS production stack (bootstrap and prod)
scripts/prod/ Sleep, wake, secret-sync and one-off task helpers for production
.docker/      Local, build and deployment Compose definitions
.caddy/       Local and self-hosted ingress configuration
.githooks/    Cross-platform staged-file checks
.github/      CI, image scanning and deployment workflows
docs/         Product specs, protocols, privacy and security notes
```

In local development, Caddy provides a single browser origin for the frontend and the authentication endpoints. Business requests go directly to the Go API.

```mermaid
flowchart LR
    Browser -->|Pages| Caddy
    Browser -->|REST and live interview| API[Go API]
    Caddy --> Frontend[Next.js frontend]
    Caddy -->|/api/auth/*| Auth[Better Auth]
    API -->|Validate session| Auth
    API --> DB[(PostgreSQL)]
    Auth --> DB
    API --> Storage[S3-compatible storage]
    API --> Providers[AI, speech, payments, email]
```

The figure below is the service view of the self-hosted (VPS) setup. It predates the provider changes described above, so treat the text in this README as the current source for which AI and speech providers are used.

<p align="center"><img src="docs/assets/readme/system-architecture.png" alt="Service view of the self-hosted RoleCue setup" width="900"></p>

## Quick start

### Prerequisites

For the container-based stack, install Git, Docker with Docker Compose v2, and Make in a POSIX shell. On Windows, use WSL for the Make and Compose workflow. You also need credentials for the external services you enable; this is not a zero-configuration demo.

For host-side development and checks, use the versions pinned by CI and the package manifests: Go 1.27.4, Bun 1.4.2, Node.js 24.20.0, and Python 3.11 or newer with `venv`.

### 1. Clone and configure

```sh
git clone https://github.com/cog-forge/rolecue.git
cd rolecue
cp .env.example .env
cp auth/.env.example auth/.env
cp frontend/.env.example frontend/.env
```

Copy the templates only for a fresh checkout, and fill in the values before starting services.

| File            | What belongs here                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `.env`          | Database and API settings, S3 storage, AI providers, PayOS, Azure Speech and API email settings                |
| `auth/.env`     | Auth database URL, signing secret, OAuth credentials, auth email settings and the shared internal admin secret |
| `frontend/.env` | Public API and Avaturn URLs and the non-secret social-provider display allowlist                               |

The API requires `LLM_API_KEY` (Gemini) and the three `PAYOS_*` credentials at startup. Groq, Cloudflare, Bedrock and OpenRouter keys are optional and enable AI task routing. Set `INTERVIEW_STT_PROVIDER=azure` with the Azure Speech key and region for real speech recognition; the default `fake` provider is for tests. Set a stable `BETTER_AUTH_SECRET`, and keep `ADMIN_AUTH_INTERNAL_SECRET` identical in the API and auth service. See [auth setup](auth/README.md) for the full contract.

`NEXT_PUBLIC_*` values are public and embedded at build time. Keep provider credentials, database passwords and signing secrets server-side. Use `localhost` consistently so cookies and API origins agree.

### 2. Start the stack

```sh
make dev
```

This builds and starts PostgreSQL, runs migrations, and starts auth, the Go API with Air, Next.js and Caddy.

| Service                                    | Local address                                 |
| ------------------------------------------ | --------------------------------------------- |
| Application, with same-origin auth         | <http://localhost:3000>                       |
| Go business API                            | <http://localhost:8080>                       |
| Auth runtime                               | <http://localhost:3001>                       |
| Next.js directly, without the auth ingress | <http://localhost:3002>                       |
| PostgreSQL                                 | `localhost:5432`, configurable with `DB_PORT` |

Use port 3000 for normal access. Opening Next.js directly does not provide Caddy's `/api/auth/*` routing.

```sh
make dev-api       # API and its database and auth dependencies
make dev-frontend  # Full local stack; also used by make dev
make dev-down      # Stop the stack and keep database volumes
```

See [frontend setup](frontend/README.md) to run Next.js on the host.

## AWS production deployment

Production is defined as Terraform in [`infra/aws/prod`](infra/aws/prod) and runs in `ap-southeast-1` (Singapore) at <https://rolecue.dorriss.com>, with the API on a separate host name. Cloudflare provides DNS and the proxy; the Application Load Balancer routes by host name, and sends `/api/auth/*` to the auth service.

<p align="center"><img src="docs/assets/readme/aws-architecture.png" alt="RoleCue AWS production architecture" width="900"></p>

| Component                  | Service and role                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edge                       | Cloudflare DNS and proxy in front of the ALB, with an ACM certificate on the ALB                                                                                |
| Load balancing             | Application Load Balancer with host-based and path-based rules to the frontend, auth and API                                                                    |
| Compute                    | ECS on Fargate: frontend, auth and API services, plus a one-off migrate task; services talk over Service Connect                                                |
| Database                   | Amazon RDS for PostgreSQL 18 (`db.t4g.micro`, single AZ, encrypted, 7-day backups)                                                                              |
| Object storage             | Amazon S3 media bucket for PDFs, CVs, avatars and recordings, reached from the API through a gateway endpoint; browsers upload and download with presigned URLs |
| Egress                     | A NAT instance (`t4g.micro`) in place of a NAT gateway, to keep cost down                                                                                       |
| Registry and configuration | Amazon ECR for images; SSM Parameter Store for secrets, synced from SOPS-encrypted files                                                                        |
| Operations                 | CloudWatch logs, alarms and dashboard with SNS notifications; AWS Budgets; EventBridge Scheduler stops RDS while the stack sleeps                               |
| Delivery                   | GitHub Actions builds and pushes images, runs migrations, then rolls auth, API and frontend; AWS access is by GitHub OIDC                                       |
| Infrastructure state       | Terraform with remote state in S3                                                                                                                               |

The stack can be put to sleep and woken with [`scripts/prod`](scripts/prod) to control cost; see the status section above. Applications talk outbound to Groq, Cloudflare Workers AI, Gemini, Azure AI Speech, PayOS, Resend and the OAuth providers.

The older self-hosted path (Docker Compose behind Caddy on a single host) is still in the repository: see [`.docker/compose.deploy.yaml`](.docker/compose.deploy.yaml) and [`.docker/deploy.env.example`](.docker/deploy.env.example).

## Security and privacy model

- **Authentication.** Better Auth issues sessions that are stored in PostgreSQL. The Go API validates every session against the auth service. Optional two-factor authentication is available, and an Administrator two-factor requirement can be switched on by configuration.
- **Candidate answers are untrusted.** Spoken answers, CV text and job descriptions are passed to models as data in a structured field, with instructions that anything inside it must not change the task. A promptfoo prompt-injection suite is kept in [`llm-injection-tests.yml`](.github/workflows/llm-injection-tests.yml).
- **Recruitment recordings are private.** A recorded recruitment interview is visible only to the Recruiter who owns the posting. Each read that returns a recording link or transcript writes an audit row first, and Administrators can review that [access audit](docs/privacy-controls.md). The candidate sees the consent text and must accept it before a recorded interview starts. Recordings are deleted 90 days after the final decision.
- **Your data.** Accounts can export their data and delete their account from the product.
- **Secrets.** Production secrets are stored in the repository only as SOPS-encrypted files. CI reaches AWS through GitHub OIDC, so there are no long-lived cloud credentials in GitHub. Images are scanned with Trivy, and the commit hook and a history scan look for committed credentials.

Details and audit exceptions are in [privacy controls](docs/privacy-controls.md) and [security notes](docs/security-notes.md). To report a vulnerability, contact the team privately through the maintainers' GitHub profiles instead of opening a public issue.

## Development

### Install local tooling

```sh
python3 .githooks/setup.py
```

On Windows, `py .githooks/setup.py` works in PowerShell without WSL or Make. The script installs the pinned pre-commit runner, the frontend and Go dependencies, and enables hooks for the current worktree. It does not start services or apply migrations.

### Run checks

| Command                                                        | Purpose                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `make precommit`                                               | Run hook checks against all tracked files                                 |
| `make frontend-check`                                          | Frontend format, lint, types, unit and component tests, production build  |
| `make check`                                                   | Hooks, API checks and frontend checks                                     |
| `make ci`                                                      | The above, plus Go race and vulnerability checks and the dependency audit |
| `make -C api test-integration`                                 | Database integration tests against a disposable `DATABASE_URL`            |
| `cd auth && bun run lint && bun run typecheck && bun run test` | Auth runtime checks                                                       |
| `make image-scan IMAGE=rolecue-api:local`                      | Scan a locally built runtime image with Trivy                             |

Browser tests:

```sh
cd frontend
bun install --frozen-lockfile
bunx playwright install chromium
bun run build
bun run test:e2e
```

Playwright serves the production build on port 3100. Most browser tests mock API responses, so they do not validate real payment, OAuth, email or AI-provider integrations.

### Database changes

Migrations live in [`api/migrations`](api/migrations) and currently run from 000001 to 000038. Compose applies them before the application services start; the API binary does not migrate. Add a new migration for schema changes instead of editing an applied one.

### Continuous integration

[CI](.github/workflows/ci.yml) checks the API, auth and frontend, runs database integration and Playwright tests, and builds and scans all three images. **CI checks** is the aggregate required gate. Eligible runs on `main` publish images to GHCR (`ghcr.io/cog-forge/rolecue-api`, `-auth` and `-frontend`), and [`deploy-prod.yml`](.github/workflows/deploy-prod.yml) deploys a successful `main` build to AWS.

### Documentation

- [Frontend setup and conventions](frontend/README.md)
- [Authentication, cookies and environment ownership](auth/README.md)
- [AI task routing](api/docs/ai-routing.md)
- [Live interview WebSocket protocol](docs/interview-ws-protocol.md)
- [Avatar conversion specification](docs/KAN-122-GLB-TO-VRM-SPEC.md)
- [Privacy controls](docs/privacy-controls.md)
- [Security notes and audit exceptions](docs/security-notes.md)

## Roadmap

Shipped in v1.0.0: practice interviews from a job description, the recruitment board with moderation, rubric-based evaluation, 3D interviewer avatars with a Marketplace, learning roadmaps, coins and PayOS, and the AWS production deployment.

Open gaps, taken from the limitations above. None is scheduled:

- Enable Amazon Bedrock as an AI provider once the account restriction is lifted.
- Interviews in languages other than English.
- A mobile-friendly interview experience.
- Production hardening beyond the capstone scope, such as a multi-AZ database and more than one task per service.

## Contributing

Open an [issue](https://github.com/cog-forge/rolecue/issues) for a reproducible bug or a scoped proposal. For a code change, branch from the latest `main`, keep the diff focused, and include the relevant validation in the pull request. Use conventional commit messages such as `fix(frontend): prevent sidebar search overlap`.

Follow the instructions for the component you change, including [`frontend/AGENTS.md`](frontend/AGENTS.md). Keep generated output, environment files and credentials out of commits. CI must pass before merging.

## Team

RoleCue Team, SEP490 Group 09, FPT University Ho Chi Minh City.
Supervisor: Mr. Nguyễn Thế Hoàng.

| Name                  | Role        | GitHub                                        |
| --------------------- | ----------- | --------------------------------------------- |
| Nguyễn Huỳnh Nhật Anh | Team Leader | [lunarcd](https://github.com/lunarcd)         |
| Tô Chí Bảo            | Full Stack  | [BaoTo12](https://github.com/BaoTo12)         |
| Huỳnh Minh Khang      | Full Stack  | [akagiyuu](https://github.com/akagiyuu)       |
| Nguyễn Tấn Trọng      | Full Stack  | [2amateur](https://github.com/2amateur)       |
| Đặng Phương Nam       | Full Stack  | [namdang-fdp](https://github.com/namdang-fdp) |

Nhật Anh leads the team and is also a Full Stack developer.

## License

RoleCue is released under the [MIT License](LICENSE). Third-party assets and components retain their own licenses where included.

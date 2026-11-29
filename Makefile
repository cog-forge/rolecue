SHELL := /bin/sh
.DEFAULT_GOAL := check

PYTHON ?= python3
TRIVY ?= trivy

.PHONY: setup tooling precommit check frontend-check frontend-audit auth-audit ci image-scan image-build ensure-local-env dev dev-api dev-frontend dev-down deploy-pull deploy-up deploy-up-selfhost deploy-down

DEPLOY_ENV_FILE ?= .docker/deploy.env
# Set DEPLOY_OVERLAY=.docker/compose.selfhost.yaml (or use deploy-up-selfhost) to put the stack behind a Cloudflare tunnel
# with no public ports. Left empty, the stack is the public Caddy deploy (ports 80/443, automatic HTTPS).
DEPLOY_OVERLAY ?=
DEPLOY_SERVICES := api auth frontend caddy$(if $(DEPLOY_OVERLAY), cloudflare-tunnel)
DEPLOY_COMPOSE := --env-file "$(DEPLOY_ENV_FILE)" -p rolecue -f .docker/compose.deploy.yaml$(if $(DEPLOY_OVERLAY), -f $(DEPLOY_OVERLAY))
LOCAL_COMPOSE := --env-file .env -p rolecue -f .docker/compose.local.yaml

setup:
	$(PYTHON) .githooks/setup.py

tooling: setup
	$(MAKE) -C api tools

precommit:
	$(PYTHON) .githooks/setup.py run --all-files

frontend-check:
	cd frontend && bun run format:check && bun run lint && bun run typecheck && bun test && bun run build

ensure-local-env:
	@test -f .env || { echo 'Copy .env.example to .env and set local values first.'; exit 1; }
	@test -f auth/.env || { echo 'Copy auth/.env.example to auth/.env first.'; exit 1; }

dev-api: ensure-local-env
	LOCAL_UID="$$(id -u)" LOCAL_GID="$$(id -g)" docker compose $(LOCAL_COMPOSE) up --build api

dev-frontend: ensure-local-env
	LOCAL_UID="$$(id -u)" LOCAL_GID="$$(id -g)" docker compose $(LOCAL_COMPOSE) up --build api frontend caddy

dev: dev-frontend

dev-down: ensure-local-env
	docker compose $(LOCAL_COMPOSE) down --remove-orphans

check: precommit
	$(MAKE) -C api check
	$(MAKE) frontend-check

ci: check
	$(MAKE) -C api test-race vuln
	$(MAKE) frontend-audit

# User-approved, tooling-only exception. It expires after 2027-01-16 UTC (extended 60 days from 2026-11-17: braces 3.0.3 is still resolved; see docs/security-notes.md).
# Picomatch has no patched npm release. Recheck GHSA-fc5q-39xc-vjpf before 2026-12-18 UTC.
# These exceptions apply only to lockfile audits; image scanning is unchanged.
frontend-audit auth-audit:
	@set --; \
	today=$$(date -u +%Y%m%d); \
	if [ "$@" = frontend-audit ] && [ "$$today" -le 20270116 ]; then \
		echo 'Temporary braces exception: GHSA-vfj7-8cjw-p6xm, expires 2027-01-16 UTC'; \
		set -- "$$@" --ignore GHSA-vfj7-8cjw-p6xm; \
	fi; \
	if [ "$$today" -le 20261218 ]; then \
		echo 'Temporary picomatch exception: GHSA-fc5q-39xc-vjpf, expires 2026-12-18 UTC'; \
		set -- "$$@" --ignore GHSA-fc5q-39xc-vjpf; \
	fi; \
	cd "$(@:-audit=)" && bun audit --audit-level=high "$$@"

# IMAGE must name an image already built/loaded into the local Docker daemon.
image-scan:
	@test -n "$(IMAGE)" || { echo 'Usage: make image-scan IMAGE=ghcr.io/cog-forge/rolecue-api:local'; exit 1; }
	$(TRIVY) image --scanners vuln --severity HIGH,CRITICAL --exit-code 1 "$(IMAGE)"

image-build:
	docker compose -f .docker/compose.build.yaml build

deploy-pull:
	@test -f "$(DEPLOY_ENV_FILE)" || { echo 'Copy .docker/deploy.env.example to .docker/deploy.env and configure it first.'; exit 1; }
	docker compose $(DEPLOY_COMPOSE) pull

deploy-up: deploy-pull
	docker compose $(DEPLOY_COMPOSE) up --detach --remove-orphans $(DEPLOY_SERVICES)

deploy-up-selfhost:
	$(MAKE) deploy-up DEPLOY_OVERLAY=.docker/compose.selfhost.yaml

deploy-down:
	@test -f "$(DEPLOY_ENV_FILE)" || { echo 'Copy .docker/deploy.env.example to .docker/deploy.env and configure it first.'; exit 1; }
	docker compose $(DEPLOY_COMPOSE) down --remove-orphans

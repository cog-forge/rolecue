#!/bin/sh
# Starts the full-stack smoke stack (compose.e2e.yaml), creates its storage bucket and waits until the API and auth
# answer. Linux only (host networking). Tear down with: docker compose -f .docker/compose.e2e.yaml down -v
set -eu
cd "$(dirname "$0")/.."

compose() { docker compose -f compose.e2e.yaml "$@"; }

wait_for() { # <url> <seconds>
    elapsed=0
    until curl --fail --silent --output /dev/null "$1"; do
        elapsed=$((elapsed + 3))
        if [ "$elapsed" -ge "$2" ]; then
            echo "Timed out waiting for $1" >&2
            compose ps --all >&2
            compose logs --tail 100 >&2
            exit 1
        fi
        sleep 3
    done
}

compose up --detach minio
wait_for http://127.0.0.1:9000/minio/health/ready 90
# A signed empty PUT creates the bucket; no extra client image is needed.
curl --fail --silent --show-error --aws-sigv4 'aws:amz:us-east-1:s3' --user 'e2e-access:e2e-storage-only' \
    --request PUT http://127.0.0.1:9000/rolecue-e2e

compose up --detach || {
    compose logs --tail 100 >&2
    exit 1
}
wait_for http://127.0.0.1:3000/_dev/health 60
wait_for http://127.0.0.1:3001/readyz 120
# The API compiles inside its container on first start.
wait_for http://127.0.0.1:8080/health 600
echo 'Full-stack smoke services are up.'

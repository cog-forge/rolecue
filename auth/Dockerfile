FROM oven/bun:1.4.2@sha256:9114c058aeae42162ee16dd5084b95fe9473970bb6bcb5b232ab1630f0546895 AS dependencies
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

FROM dependencies AS build
COPY tsconfig.json ./
COPY src ./src
RUN bun run typecheck && bun run build

FROM oven/bun:1.4.2@sha256:9114c058aeae42162ee16dd5084b95fe9473970bb6bcb5b232ab1630f0546895 AS production-dependencies
WORKDIR /app
COPY package.json bun.lock ./
# Better Auth declares Vitest as an optional peer for its test utilities.
RUN bun install --production --omit peer --frozen-lockfile --ignore-scripts

FROM cgr.dev/chainguard/wolfi-base:latest@sha256:37b0731176b66bf79b928f00b7f0c650d18c633a862ac6b131eef58d2072e709 AS runtime
RUN apk add --no-cache ca-certificates libstdc++ libgcc && adduser -D -u 10001 rolecue
COPY --from=dependencies /usr/local/bin/bun /usr/local/bin/bun
# AWS RDS CA bundle for sslmode=verify-full&sslrootcert=/etc/ssl/certs/rds-global-bundle.pem (see .docker/certs/README.md).
COPY --chmod=0644 certs/rds-global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
WORKDIR /app
COPY --from=production-dependencies --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=build --chown=10001:10001 /app/dist ./dist
USER rolecue
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=6s --start-period=15s --retries=3 CMD bun -e 'const r=await fetch("http://127.0.0.1:"+process.env.PORT+"/readyz");process.exit(r.ok?0:1)'
CMD ["bun", "dist/server.js"]

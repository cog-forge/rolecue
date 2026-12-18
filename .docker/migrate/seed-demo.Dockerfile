# Run explicitly on a migrated RoleCue database.
FROM oven/bun:1.4.2@sha256:9114c058aeae42162ee16dd5084b95fe9473970bb6bcb5b232ab1630f0546895
WORKDIR /app
COPY auth/package.json auth/bun.lock ./
RUN bun install --production --omit peer --frozen-lockfile --ignore-scripts
COPY api/certs/rds-global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
COPY api/migrations/seed-demo.mjs ./
COPY api/migrations/seed-demo/ ./seed-demo/
USER bun
ENTRYPOINT ["bun", "/app/seed-demo.mjs"]
CMD ["seed"]

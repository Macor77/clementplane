FROM node:22-bookworm-slim AS node
FROM billing-test
RUN apt-get update && apt-get install -y --no-install-recommends chromium openssl fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node

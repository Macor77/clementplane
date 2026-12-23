FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM postgres:17-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils python3-psycopg python3-cryptography \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL --retry 3 https://github.com/PostgREST/postgrest/releases/download/v14.1/postgrest-v14.1-linux-static-x86-64.tar.xz -o /tmp/postgrest.tar.xz \
    && echo 'bdab6ab3389ca0d6c1f3b8363491674dbca71875c3f30261d92d8fecdde35277  /tmp/postgrest.tar.xz' | sha256sum -c - \
    && tar -xJf /tmp/postgrest.tar.xz -C /usr/local/bin postgrest && rm /tmp/postgrest.tar.xz
RUN mkdir -p /opt/fixture-auth && curl -fsSL --retry 3 https://github.com/supabase/auth/releases/download/v2.197.0/auth-v2.197.0-amd64.tar.xz -o /tmp/auth.tar.xz \
    && echo 'b5c2991d1df760c9b099c1c2395a94bd1c2f83ed58901934921997179dc9f7ea  /tmp/auth.tar.xz' | sha256sum -c - \
    && tar -xJf /tmp/auth.tar.xz -C /opt/fixture-auth && rm /tmp/auth.tar.xz
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
COPY --from=frontend /app/node_modules /app/node_modules
WORKDIR /app
COPY tests/billing/phone_relay.py tests/billing/
ENV BILLING_TEST_PGBIN=/usr/lib/postgresql/17/bin BILLING_TEST_GOTRUE=/opt/fixture-auth/auth BILLING_TEST_POSTGREST=/usr/local/bin/postgrest PYTHONDONTWRITEBYTECODE=1
USER postgres
ENTRYPOINT ["python3", "tests/billing/phone_relay.py"]

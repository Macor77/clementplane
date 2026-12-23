FROM postgres:17-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends age clamav-daemon python3-venv nodejs node-pg python3-psycopg python3-cryptography python3-lxml default-jre-headless ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL --retry 3 https://github.com/PostgREST/postgrest/releases/download/v14.1/postgrest-v14.1-linux-static-x86-64.tar.xz -o /tmp/postgrest.tar.xz \
    && echo 'bdab6ab3389ca0d6c1f3b8363491674dbca71875c3f30261d92d8fecdde35277  /tmp/postgrest.tar.xz' | sha256sum -c - \
    && tar -xJf /tmp/postgrest.tar.xz -C /usr/local/bin postgrest && rm /tmp/postgrest.tar.xz
RUN mkdir -p /opt/fixture-auth && curl -fsSL --retry 3 https://github.com/supabase/auth/releases/download/v2.197.0/auth-v2.197.0-amd64.tar.xz -o /tmp/auth.tar.xz \
    && echo 'b5c2991d1df760c9b099c1c2395a94bd1c2f83ed58901934921997179dc9f7ea  /tmp/auth.tar.xz' | sha256sum -c - \
    && tar -xJf /tmp/auth.tar.xz -C /opt/fixture-auth && rm /tmp/auth.tar.xz
COPY prepare_validators.py /tmp/prepare_validators.py
RUN python3 /tmp/prepare_validators.py /opt/ubl
COPY requirements-scan.txt /tmp/requirements-scan.txt
RUN python3 -m venv --system-site-packages /opt/scanner \
    && /opt/scanner/bin/pip install --disable-pip-version-check --no-cache-dir --only-binary=:all: -r /tmp/requirements-scan.txt
ENV PATH="/opt/scanner/bin:${PATH}" BILLING_TEST_CLAMD=/usr/sbin/clamd
ENV BILLING_TEST_PGBIN=/usr/lib/postgresql/17/bin BILLING_TEST_GOTRUE=/opt/fixture-auth/auth BILLING_TEST_UBL_VALIDATORS=/opt/ubl BILLING_TEST_POSTGREST=/usr/local/bin/postgrest PYTHONDONTWRITEBYTECODE=1

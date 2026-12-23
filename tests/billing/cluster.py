"""Fresh PostgreSQL on authenticated loopback. No external DSN or Supabase project."""
import contextlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import tempfile

import psycopg

ROOT = Path(__file__).resolve().parents[2]
DDL = ROOT / "supabase/operations/billing"


class Cluster:
    def __init__(self):
        self.temp = tempfile.TemporaryDirectory(prefix="cp-billing-")
        self.base = Path(self.temp.name)
        explicit_path = os.environ.get("BILLING_TEST_PGBIN")
        self.bin = Path(explicit_path) if explicit_path else Path(
            subprocess.check_output(["pg_config", "--bindir"], text=True).strip()
        )
        # Remove libpq defaults, including PGHOSTADDR and PGSERVICE, from this test process.
        for key in list(os.environ):
            if key.startswith("PG"):
                os.environ.pop(key)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.password = secrets.token_urlsafe(32)
        self.env = os.environ.copy()
        self.env.update(PGHOST="127.0.0.1", PGPASSWORD=self.password, PGUSER="fixture_owner", PGDATABASE="postgres", PGPORT=str(self.port))
        self.started = False

    def tool(self, name, *args):
        return subprocess.run([self.bin / name, *args], env=self.env, check=True,
                              capture_output=True, text=True).stdout

    def start(self):
        password_file = self.base / "init-password"
        password_file.write_text(self.password)
        password_file.chmod(0o600)
        self.tool("initdb", "-D", self.base / "data", "-U", "fixture_owner", "-A", "scram-sha-256", "--pwfile", password_file,
                  "--no-locale", "-E", "UTF8")
        password_file.unlink()
        self.tool("pg_ctl", "-D", self.base / "data", "-l", self.base / "postgres.log",
                  "-o", f"-c unix_socket_directories='' -c listen_addresses=127.0.0.1 -p {self.port}", "-w", "start")
        self.started = True

    def close(self):
        if self.started:
            self.tool("pg_ctl", "-D", self.base / "data", "-m", "fast", "-w", "stop")
        self.temp.cleanup()

    @contextlib.contextmanager
    def connect(self, db="postgres", role=None, user=None, aal="aal2"):
        # Explicit connection parameters even when the caller has libpq defaults.
        with psycopg.connect(host="127.0.0.1", port=self.port, password=self.password, dbname=db, user="fixture_owner",
                             options="-c statement_timeout=15000 -c lock_timeout=10000") as connection:
            if role:
                connection.execute(psycopg.sql.SQL("set local role {}").format(psycopg.sql.Identifier(role)))
                claims = {"sub": str(user) if user else None, "aal": aal}
                connection.execute("select set_config('request.jwt.claims',%s,true)", (json.dumps(claims),))
            yield connection

    def install(self):
        with self.connect() as conn:
            conn.execute("""
                create role anon nologin;
                create role authenticated nologin;
                create role service_role nologin bypassrls;
                create schema if not exists auth;
                grant usage on schema auth to authenticated;
                create table if not exists auth.users(id uuid primary key);
                create or replace function auth.jwt() returns jsonb language sql stable as $$
                  select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
                create or replace function auth.uid() returns uuid language sql stable as $$
                  select (auth.jwt()->>'sub')::uuid $$;
                create table public.trainers(id uuid primary key,user_id uuid references auth.users on delete cascade);
                create table public.trainer_availability_contacts(id uuid primary key,trainer_id uuid,organization_id uuid,organization_name text,contact_name text,email text);
                create table public.organization_members(user_id uuid references auth.users on delete cascade,role text);
                create table public.trainer_personal_missions(id uuid primary key,owner_user_id uuid,trainer_id uuid,
                  formation text,title text,client_name text,fee_unit text,fee numeric,dates jsonb,status text,city text,postal_code text);
                create table public.organizations(id uuid primary key,name text);
                create table public.missions(id uuid primary key,organization_id uuid,formation text,intitule text,cout_formateur numeric,client text,ville text,code_postal text);
                create table public.mission_dates(mission_id uuid,date date);
                create table public.mission_formateurs(mission_id uuid,formateur_id uuid,statut text);
                create table public.platform_admins(user_id uuid references auth.users on delete cascade);
            """)
            migration = ROOT / "supabase/migrations/20260820190000_trainer_availability_contacts.sql"
            profile = re.search(r"create or replace function public\.current_trainer_profile_id\(\).*?\$\$;", migration.read_text(), re.S)
            conn.execute(profile.group())
        with self.connect() as conn:
            conn.execute("set clementplane.billing_fixture='on'")
            for path in sorted(DDL.glob("*.sql")):
                conn.execute(path.read_text())


def set_pilot(conn,*users):
    """Populate only the disposable cluster with the fictional accounts of one test."""
    conn.execute("delete from billing.pilot_seats")
    conn.execute("insert into billing.pilot_control(enabled) values(true) on conflict(singleton) do update set enabled=true")
    for slot,user in enumerate(users,1):
        conn.execute("insert into billing.pilot_seats(slot,user_id,enabled) values(%s,%s,true)",(slot,user))


def store_fixture_pdf(conn, entity, document, command, encoded):
    """Seed test-only bytes inside the same loopback transaction as the synthetic case."""
    with conn.transaction():
        if conn.execute("""
            select session_user='fixture_owner' and current_user='authenticated'
               and inet_client_addr()=inet '127.0.0.1' and inet_server_addr()=inet '127.0.0.1'
               and billing_api.evidence_authority(%s,%s,%s)=auth.uid()
        """, (entity, document, command)).fetchone()[0] is not True:
            raise RuntimeError("Expected an authorized local evidence fixture")
        conn.execute("set local role billing_evidence_worker")
        stored = conn.execute("""select billing.store_evidence(%s,%s,%s,'preuve.pdf','application/pdf',%s)""",
                              (entity, document, command, encoded)).fetchone()[0]
        conn.execute("set local role authenticated")
        if stored != command:
            raise RuntimeError("Evidence fixture command mismatch")

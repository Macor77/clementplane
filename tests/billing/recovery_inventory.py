"""Reconcile every permanent application table in a disposable rehearsal.

The SQL runs in one snapshot and returns only counts and content digests.
This deliberately excludes platform-managed schemas and the separate Auth test.
"""
from psycopg import sql

from cluster import Cluster

SCHEMAS = ("activity_private", "calendar_private", "dossier", "email_delivery_private",
           "microsoft_calendar_private", "notification_private", "public", "billing", "billing_api")


def _inventory_query(conn):
    keys = conn.execute("""
        select n.nspname, c.relname, c.relpersistence, c.relkind
        from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname=any(%s) and c.relkind in ('r','p','f','m')
        order by n.nspname collate "C", c.relname collate "C"
    """, (list(SCHEMAS),)).fetchall()
    if not keys or any(p != 'p' or kind not in ('r', 'p') for _, _, p, kind in keys):
        raise ValueError("Unexpected rehearsal tables")
    # Use ONLY so that partitions are counted once. Preserve duplicates,
    # decimal scale and nulls, regardless of insertion order or DB collation.
    return sql.SQL(" union all ").join(
        sql.SQL("""select {} as namespace, {} as relation, count(*) as rows,
            encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t)
                order by to_jsonb(t)::text collate "C"),'[]')::text,'UTF8')),'hex') as digest
            from only {} as t""").format(sql.Literal(schema), sql.Literal(table),
                                         sql.Identifier(schema, table))
        for schema, table, _, _ in keys)


def inventory(pg):
    if type(pg) is not Cluster or not pg.started:
        raise ValueError("Disposable rehearsal server required")
    with pg.connect() as conn:
        conn.execute("""
            set transaction isolation level repeatable read, read only;
            set local time zone 'UTC';
            set local datestyle='ISO, YMD';
            set local bytea_output='hex';
            set local search_path=pg_catalog;
        """)
        if not conn.execute("""select current_setting('data_directory')=%s
            and inet_server_addr()=inet '127.0.0.1' and inet_server_port()=%s
            and current_user='fixture_owner'""", (str(pg.base / "data"), pg.port)).fetchone()[0]:
            raise RuntimeError("Unexpected server")
        return {(schema, table): (count, digest)
                for schema, table, count, digest in conn.execute(_inventory_query(conn))}

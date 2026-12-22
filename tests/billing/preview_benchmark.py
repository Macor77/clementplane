"""Measure two access-filtered reads on one warm, local, disposable data set."""
import json
from statistics import median

from clean_start import fresh
from preview_install import FIXTURES, migration
from preview_permissions_fixture import seed

POLICIES = FIXTURES / "preview_policies.sql"


def baseline():
    changes = POLICIES.read_text(encoding="utf-8")
    ddl = migration()
    if not changes or ddl.count(changes) != 1:
        raise RuntimeError("Review isolated preview package")
    return ddl.replace(changes, ""), changes


def populate(conn, ids, rows):
    conn.execute("""
        insert into cp_rehearsal.support_requests
            (requester_user_id,requester_email,audience,category,category_key,requester_profile,message)
        select case when i %% 50=0 then %s else %s end,'essai@example.invalid',
               'trainer','Compte','account_question','trainer','Question fictive'
        from generate_series(1,%s) i
    """, (ids["alex"], ids["sam"], rows))
    conn.execute("""
        insert into cp_rehearsal.mission_trainer_history(mission_id,trainer_id,action,actor_type)
        select case when i %% 50=0 then %s else %s end, case when i %% 50=0 then %s else %s end,
               'assigned','system' from generate_series(1,%s) i
    """, (ids["job_a"], ids["job_b"], ids["alex_card"], ids["sam_card"], rows))
    conn.execute("analyze cp_rehearsal.support_requests; analyze cp_rehearsal.mission_trainer_history")


def describe(plan):
    yield plan
    for inner in plan.get("Plans", []):
        yield from describe(inner)


def measure(conn, actor, query, repeats):
    with conn.transaction(force_rollback=True):
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claims', %s, true), set_config('request.jwt.claim.sub',%s,true)",
                     (json.dumps({"role": "authenticated", "sub": str(actor)}), str(actor)))
        visible = conn.execute(query, prepare=False).fetchone()[0]
        times = []
        for _ in range(repeats):
            result = conn.execute("explain (analyze, buffers, timing off, format json) " + query,
                                  prepare=False).fetchone()[0][0]
            times.append(result["Execution Time"])
        return dict(visible=visible, median_ms=median(times),
                    init_loops=[p["Actual Loops"] for p in describe(result["Plan"])
                                if p.get("Parent Relationship") == "InitPlan"])


def benchmark(rows=20000, repeats=7):
    if not 50 <= rows <= 50000 or not 1 <= repeats <= 15:
        raise ValueError("Limited to the synthetic rehearsal")
    initial, changes = baseline()
    report = {}
    with fresh() as (_, conn), conn.transaction(force_rollback=True):
        conn.execute("set local jit=off; set local statement_timeout='30s'")
        conn.execute(initial, prepare=False)
        accounts = seed(conn)
        populate(conn, accounts, rows)
        queries = {
            "support": ("select count(*) from cp_rehearsal.support_requests", rows // 50 + 1),
            "missions": ("select count(*) from cp_rehearsal.mission_trainer_history", rows // 50 + 2),
        }
        for step in ("before", "after"):
            if step == "after":
                conn.execute(changes, prepare=False)
            report[step] = {}
            for name, (query, expected) in queries.items():
                sample = measure(conn, accounts["alex"], query, repeats)
                if sample["visible"] != expected:
                    raise RuntimeError("Different visible rows in " + name)
                report[step][name] = sample
    return report


if __name__ == "__main__":
    print(json.dumps(benchmark(), indent=2))

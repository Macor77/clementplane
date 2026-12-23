"""Read-only pilot checks. Never activate a seat or create a series."""
from uuid import UUID

from pilot_roster import _review_roster
from pilot_series import SeriesPlan, _opening, _series_status


def _plan_review(plans, plan_type, verify):
    """Check all disabled seats and all distinct issuers in the caller's snapshot.

    Issuer ranks follow first appearance by slot, then approved grant order.
    Unexpected or malformed plan entries are identified by their input position.
    Both start at one. Only the operator's separate list maps them to identities.
    """
    supplied = tuple(plans) if isinstance(plans, (list, tuple)) else None

    def finish(conn, today, expected, issues):
        grants = [seat.grants for _, seat in sorted(expected.items())]
        issuers = {}
        for pairs in grants:
            for entity, _ in pairs:
                issuers[entity] = issuers.get(entity, 0) + 1
        summary = {
            "read_only_slots": sorted(slot for slot, s in expected.items()
                                      if all(role == "reader" for _, role in s.grants)),
            "multi_entity_slots": sorted(slot for slot, s in expected.items() if len(s.grants) > 1),
            "entities": len(issuers),
            "shared_entities": sum(count > 1 for count in issuers.values()),
            "verified_series": 0,
        }
        by_entity = {}
        if supplied is None:
            issues.append("invalid_plans")
        for position, plan in enumerate(supplied or (), 1):
            if type(plan) is not plan_type or type(plan.entity) is not UUID:
                issues.append(f"invalid_entry:{position}")
            elif plan.entity not in issuers:
                issues.append(f"unexpected_plan:{position}")
            else:
                by_entity.setdefault(plan.entity, []).append(plan)

        for rank, entity in enumerate(issuers, 1):
            matches = by_entity.get(entity, [])
            if not matches:
                issues.append(f"missing_plan:{rank}")
            elif len(matches) > 1:
                issues.append(f"duplicate_plan:{rank}")
            else:
                reasons = verify(conn, today, matches[0])
                if reasons:
                    issues.extend(f"{reason}:{rank}" for reason in reasons)
                else:
                    summary["verified_series"] += 1
        return {"ready": not issues, "issues": issues, "summary": summary}

    return finish


def _review_plans(cluster, approved, plans, plan_type, verify):
    return _review_roster(cluster, approved, finish=_plan_review(plans, plan_type, verify))


def _verify_opening(conn, today, plan):
    result = _series_status(conn, plan, _opening(plan, today))
    if result["status"] == "ready":
        # The operator could initialize this series but has not done so.
        return ["series_uninitialized"]
    return result["issues"]


def check_readiness(cluster, approved, plans):
    """First opening only. A series with issued documents must never pass here."""
    return _review_plans(cluster, approved, plans, SeriesPlan, _verify_opening)

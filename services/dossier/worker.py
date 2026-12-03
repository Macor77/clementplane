"""Run as a supervised process. Due times use Europe/Paris, including change of clock."""

import os
import time
from datetime import date, timedelta
from urllib.parse import quote, urlencode
import httpx
from core import code, database, digest, invitation, today
from gateway import gateway_mode, link_hash, rpc


def maintain(db):
    db.execute("""delete from versions where retired_at <= now()-interval '30 days'""")
    db.execute("delete from events where at <= now()-interval '180 days'")
    db.execute("delete from sessions where expires<=now()")
    db.execute("delete from challenges where expires<=now()")
    db.execute("delete from limits where started<now()-interval '2 days'")
    db.execute("delete from mail where created_at<now()-interval '30 days'")
    db.execute(
        """delete from shares where revoked_at<now()-interval '30 days' or ends<%s""",
        (today() - timedelta(days=30),),
    )
    db.execute(
        """insert into mail(unique_key,owner_id,version_id,kind,expiry,days_before)
        select concat('reminder/',v.id,'/',v.expiry,'/',k.days), d.owner_id,v.id,'reminder',v.expiry,k.days
        from versions v join documents d on d.current_version=v.id
        cross join lateral (select case when v.expiry-%s::date <=7 then 7 else 30 end as days) k
        where v.expiry between %s::date+1 and %s::date+30 and v.expiry_set_on<=v.expiry-k.days
        on conflict(unique_key) do nothing""",
        (today(),) * 3,
    )


def message(db, j):
    if j["kind"] == "reminder":
        doc = db.execute(
            """select a.email from versions v join documents d on d.current_version=v.id
            join accounts a on a.id=d.owner_id where v.id=%s and v.expiry=%s and v.expiry-%s::date between %s and %s and v.expiry_set_on<=v.expiry-%s""",
            (
                j["version_id"],
                j["expiry"],
                today(),
                1 if j["days_before"] == 7 else 8,
                j["days_before"],
                j["days_before"],
            ),
        ).fetchone()
        if doc:
            return format_message("reminder", doc["email"], expiry=j["expiry"])
        return None
    s = db.execute(
        "select * from today_shares where id=%s and state='active'", (j["share_id"],)
    ).fetchone()
    if not s:
        return None
    if (
        j["kind"] == "replacement"
        and not db.execute(
            """select 1 from items i join documents d on d.id=i.doc_id
        where i.share_id=%s and d.current_version=%s""",
            (s["id"], j["version_id"]),
        ).fetchone()
    ):
        return None
    address = s["email"]
    if not address:
        manager = db.execute(
            """select a.email from managers m join accounts a on a.id=m.user_id where organization_id=%s
            order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,m.user_id limit 1""",
            (s["org_id"],),
        ).fetchone()
        if not manager:
            return None
        address = manager["email"]

    if j["kind"] == "code":
        c = db.execute(
            "select nonce from challenges where share_id=%s and nonce=%s and expires>now() and attempts<5",
            (s["id"], j["challenge"]),
        ).fetchone()
        if not c:
            return None
        return format_message("code", address, nonce=c["nonce"])
    trainer = db.execute(
        """select trainer_id, nullif(trim(concat_ws(' ', first_name, last_name)), '') as trainer_name
        from trainer_labels where user_id=%s""", (s["owner_id"],),
    ).fetchone()
    return format_message(
        j["kind"], address, s["id"], bool(s["email"]), org_id=s["org_id"],
        trainer_name=trainer["trainer_name"] if trainer else None,
        trainer_id=trainer["trainer_id"] if trainer else None,
    )


def format_message(kind, address, share=None, guest=False, nonce=None, expiry=None,
                   *, trainer_name=None, trainer_id=None, org_id=None):
    origin = os.environ["DOSSIER_WEB_ORIGIN"].rstrip("/")
    if kind == "reminder":
        return address, "Échéance de votre dossier professionnel", (
            f"Un document arrive à échéance le {expiry.strftime('%d/%m/%Y')}. {origin}/formateur/dossier"
        )
    if kind == "code":
        return address, "Votre code Clementplane", f"Votre code temporaire est {code(nonce)}."

    # Names are profile data. Keep the subject on one line and send plain text only.
    name = " ".join((trainer_name or "").split())
    sender = "".join(char for char in name if char.isprintable())[:160].strip() or "Un formateur"
    if kind == "invite":
        subject = f"{sender} partage des documents avec vous"
        opening = f"{sender} vous donne accès à des documents de son dossier professionnel sur Clementplane."
    else:
        subject = f"{sender} a remplacé un document partagé"
        opening = f"{sender} a mis à jour un document de son dossier professionnel partagé avec vous sur Clementplane."
    if guest:
        link = (os.getenv("DOSSIER_GUEST_ORIGIN") or origin).rstrip("/") + "/dossier-invite.html#" + invitation(share)
        instructions = (
            "Pour consulter ou télécharger les documents, ouvrez votre invitation. "
            "Demandez ensuite un code de vérification sur cette page. Vous le recevrez à cette adresse e-mail."
        )
        action = "Ouvrir mon invitation"
    else:
        params = {"org": org_id, "space": "organization"} if org_id else {"space": "organization"}
        if trainer_id and org_id:
            path = "/formateur/view/" + quote(str(trainer_id), safe="")
            instructions = (
                "Dans votre espace organisme, ouvrez la fiche du formateur, puis cliquez sur "
                "« Documents partagés » pour consulter ou télécharger les pièces."
            )
            action = "Ouvrir la fiche du formateur"
        else:
            # A previously shared dossier can outlive its trainer profile.
            path = "/dossiers-recus"
            instructions = "Ouvrez « Dossiers reçus » dans votre espace organisme pour consulter ou télécharger les pièces."
            action = "Ouvrir les dossiers reçus"
        link = origin + path + "?" + urlencode(params)

    return address, subject, f"Bonjour,\n\n{opening}\n\n{instructions}\n\n{action}\n{link}"


def deliver(j, payload):
    address, subject, content = payload
    mode = os.getenv("DOSSIER_MAIL_MODE", "off")
    if mode == "off":
        return "held"
    if mode == "test" and address.lower() not in os.getenv(
        "DOSSIER_TEST_MAILBOXES", ""
    ).lower().split(","):
        return "held"
    if mode not in ("test", "live"):
        return "held"
    try:
        result = httpx.post(
            "https://api.brevo.com/v3/smtp/email",
            timeout=8,
            headers={"api-key": os.environ["BREVO_API_KEY"]},
            json={
                "sender": {"email": "contact@clementplane.fr", "name": "Clementplane"},
                "to": [{"email": address, "contactPixelTrackingConsent": False}],
                "subject": subject,
                "textContent": content,
                "headers": {"idempotencyKey": str(j["id"])},
            },
        )
    except httpx.HTTPError:
        return "unknown"
    if result.status_code == 429:
        return "retry"
    return (
        "accepted"
        if result.is_success
        else ("unknown" if result.status_code >= 500 else "failed")
    )


def register_code(share, nonce):
    proof = digest("gateway-code", str(share) + "/" + code(nonce))
    rpc("worker", "bind-code", {"share": share, "nonce": nonce, "code_hash": proof})


def maintain_gateway():
    rpc("worker", "maintain", {})
    # Fill validators for invitations and unexpired challenges issued by the earlier SQL service.
    for share in rpc("worker", "legacy-links", {}):
        rpc("worker", "bind-link", {"share": share, "link_hash": link_hash(share)})
    for row in rpc("worker", "legacy-codes", {}):
        register_code(row["share_id"], row["nonce"])


def process_gateway_job():
    job = rpc("worker", "claim", {})
    if not job:
        return False
    data = rpc("worker", "prepare", {"job": job["id"]})
    outcome = "cancelled"
    if data:
        if data["kind"] == "code":
            register_code(data["share"], data["nonce"])
        expiry = date.fromisoformat(data["expiry"]) if data["expiry"] else None
        payload = format_message(
            data["kind"], data["email"], data["share"], data["guest"], data["nonce"], expiry,
            trainer_name=data.get("trainer_name"), trainer_id=data.get("trainer_id"), org_id=data.get("org_id"),
        )
        outcome = deliver(job, payload)
    rpc("worker", "finish", {"job": job["id"], "outcome": outcome})
    return True


def process_one():
    if gateway_mode():
        return process_gateway_job()
    # Commit an in-flight marker before invoking Brevo. A crash leaves an ambiguous send for reconciliation.
    with database() as db:
        j = db.execute("""update mail set state='sending',attempts=attempts+1 where id=(
            select id from mail where state in ('queued','retry') and due<=now() order by due
            for update skip locked limit 1) returning *""").fetchone()
    if not j:
        return False
    with database() as db:
        payload = message(db, j)
        outcome = deliver(j, payload) if payload else "cancelled"
        if outcome == "retry" and j["attempts"] >= 4:
            outcome = "failed"
        db.execute(
            "update mail set state=%s,due=now()+make_interval(mins=>%s) where id=%s",
            (outcome, 2 ** j["attempts"], j["id"]),
        )
    return True


def run():
    last = 0
    while True:
        if os.getenv("DOSSIER_ENABLED") == "1":
            try:
                if time.monotonic() - last > 60 or not last:
                    if gateway_mode():
                        maintain_gateway()
                    else:
                        with database() as db:
                            maintain(db)
                    last = time.monotonic()
                if process_one():
                    continue
            except Exception:
                print("dossier_worker_unavailable", flush=True)
        time.sleep(5)


if __name__ == "__main__":
    run()

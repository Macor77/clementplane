"""Fixed dossier operations over the Data API. No SQL, DB login or admin key on the VPS."""
import base64
import hashlib
import hmac
import os
import re
import secrets
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

from core import date_field, digest, fields, guest_email, invitation, uuid, uuid_set
from protection import seal, unseal
from owner import prepare_compatible_copy


def gateway_mode():
    mode = os.getenv("DOSSIER_DB_TRANSPORT", "postgres")
    if mode not in ("postgres", "postgrest"):
        raise RuntimeError("Unknown dossier database transport")
    return mode == "postgrest"


def rpc(channel, action, payload, bearer=""):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    url = urlsplit(base)
    if (url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("127.0.0.1", "::1", "localhost"))
            or url.username or url.password or url.path or url.query or url.fragment):
        raise HTTPException(503, "Configuration de la connexion indisponible.")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
    if not url.hostname or not key.startswith("sb_publishable_"):
        raise HTTPException(503, "Clé publique de connexion indisponible.")
    headers = {"apikey": key}
    token_name = "DOSSIER_WORKER_GATEWAY_TOKEN" if channel == "worker" else "DOSSIER_API_GATEWAY_TOKEN"
    token = os.environ.get(token_name, "")
    if channel not in ("portal", "guest", "worker") or not re.fullmatch(r"[a-f0-9]{64}", token):
        raise HTTPException(503, "Autorisation du service indisponible.")
    headers["x-dossier-gateway"] = token
    if channel == "portal":
        if not bearer.startswith("Bearer ") or len(bearer) > 16384:
            raise HTTPException(401)
        headers["Authorization"] = bearer
    try:
        # PostgREST verifies the signed user JWT. The portal also checks the current DB session.
        with httpx.Client(timeout=35, follow_redirects=False, trust_env=False) as client:
            response = client.post(base + "/rest/v1/rpc/clementplane_dossier_" + channel,
                                   headers=headers, json={"operation": action, "payload": payload})
        data = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Service documentaire indisponible.") from None
    if response.status_code == 200:
        return data
    error = data.get("code", "") if isinstance(data, dict) else ""
    if error in ("PT403", "PT404", "PT409", "PT413", "PT422", "PT428", "PT429"):
        raise HTTPException(int(error[2:]), data["message"])
    if error in ("23503", "23505", "40001", "40P01"):
        raise HTTPException(409, "Conflit. Actualisez puis réessayez.")
    if error in ("22P02", "23502", "23514", "22007", "22008"):
        raise HTTPException(422, "Vérifiez les champs du formulaire.")
    if response.status_code == 401 and channel == "portal" and error != "42501":
        raise HTTPException(401)
    raise HTTPException(503, "Service documentaire indisponible.")


def link_hash(sid):
    return hashlib.sha256(invitation(sid).encode("ascii")).hexdigest()


def guest_dispatch(action, body, file_response):
    if action in ("request-code", "verify-code"):
        link = body.get("link")
        if not isinstance(link, str) or not link.isascii() or len(link) != 101:
            raise HTTPException(403, "Invitation indisponible.")
        sid = str(uuid(link.split(".")[0]))
        if not hmac.compare_digest(link, invitation(sid)):
            raise HTTPException(403, "Invitation indisponible.")
        params = {"share": sid, "link": link}
        if action == "request-code":
            return rpc("guest", action, params)
        token = secrets.token_urlsafe(32)
        params.update(guess=digest("gateway-code", sid + "/" + str(body.get("code", ""))),
                      session_hash=digest("session", token))
        if rpc("guest", action, params) is not True:
            raise HTTPException(403, "Code incorrect ou expiré.")
        return {"session": token}
    token = body.get("session")
    if not isinstance(token, str) or len(token) != 43:
        if action == "guest-close":
            return {}
        raise HTTPException(403)
    params = {"session_hash": digest("session", token)}
    if action == "guest-file":
        return read_file("guest", action, body, params, "", file_response)
    return rpc("guest", action, params)


def read_file(channel, action, body, params, bearer, file_response):
    doc, version = uuid(body.get("doc")), uuid(body.get("version"))
    params.update(doc=str(doc), version=str(version), download=bool(body.get("download")))
    row = rpc(channel, action, params, bearer)
    row["bytes"] = unseal(row["key_id"], doc, version, row["mime"], base64.b64decode(row.pop("envelope"), validate=True))
    response = file_response(row, body)
    # Recheck access after decryption/rendering, before delivering any bytes.
    rpc(channel, "guest-file-confirm" if channel == "guest" else "file-confirm", params, bearer)
    return response


def metadata(body):
    kind, title, issued, expiry, mode, note = fields(body)
    return dict(kind=kind, title=title, issued=issued and issued.isoformat(),
                expiry=expiry and expiry.isoformat(), expiry_mode=mode, note=note)


def portal_dispatch(action, body, bearer, scan_file, file_response):
    if action in ("request-code", "verify-code", "guest-list", "guest-file", "guest-close"):
        return guest_dispatch(action, body, file_response)
    params = {}
    if action in ("overview", "accept-agreement", "upload", "prepare-compatible-copy"):
        params["agreement"] = os.environ.get("DOSSIER_AGREEMENT_SHA256") or None
    if action == "accept-agreement":
        params.update(sha256=body.get("sha256"), accepted=body.get("accepted") is True)
    elif action in ("upload", "prepare-compatible-copy"):
        meta = metadata(body)
        doc, version = uuid(body.get("doc")), uuid(body.get("request"))
        params.update(doc=str(doc), request=str(version))
        previous = rpc("portal", "upload-check", params, bearer)
        if previous.get("id"):
            if action == "prepare-compatible-copy":
                raise HTTPException(409, "Cette version est déjà enregistrée.")
            return previous
        if action == "prepare-compatible-copy":
            if body.get("previous") is not None:
                rpc("portal", "edit-check", {"doc": str(doc), "previous": str(uuid(body["previous"]))}, bearer)
            return prepare_compatible_copy(body)
        mime, clean = scan_file(body)
        kid, envelope = seal(doc, version, mime, clean)
        params.update(meta, mime=mime, key_id=kid, envelope=base64.b64encode(envelope).decode("ascii"))
        if body.get("previous") is not None:
            params.update(previous=str(uuid(body["previous"])),
                          recipients=sorted(map(str, uuid_set(body.get("recipients", [])))),
                          notify=sorted(map(str, uuid_set(body.get("notify", [])))))
        action = "upload-save"
    elif action == "share":
        sid = str(uuid(body.get("request")))
        params.update(request=sid, docs=sorted(map(str, uuid_set(body.get("docs"), 30))))
        if body.get("org"):
            target = params["org"] = str(uuid(body["org"]))
        else:
            target = params["email"] = guest_email(body.get("email"))
            params["link_hash"] = link_hash(sid)
        params["target_hash"] = digest("target", target)
    elif action in ("edit", "delete"):
        params.update(doc=str(uuid(body.get("doc"))), previous=str(uuid(body.get("previous"))))
        if action == "edit":
            rpc("portal", "edit-check", params, bearer)
            params.update(metadata(body))
    elif action == "history":
        params["doc"] = str(uuid(body.get("doc")))
    elif action in ("revoke", "renew", "resend"):
        params["share"] = str(uuid(body.get("share")))
        if action == "resend":
            params["request"] = str(uuid(body.get("request")))
            target = rpc("portal", "resend-target", params, bearer)["target"]
            params["target_hash"] = digest("target", target)
    elif action in ("inbox", "contents", "file"):
        if action != "file" or body.get("share"):
            params["org"] = str(uuid(body.get("org")))
            if action == "inbox" and "trainer_id" in body:
                params["trainer_id"] = str(uuid(body["trainer_id"]))
            if action != "inbox":
                params["share"] = str(uuid(body.get("share")))
        if action == "file":
            return read_file("portal", action, body, params, bearer, file_response)
    if action in ("share", "renew"):
        end = date_field(body.get("ends"))
        params["ends"] = end and end.isoformat()
    return rpc("portal", action, params, bearer)

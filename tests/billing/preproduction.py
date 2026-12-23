"""Read-only rehearsal for a dedicated Supabase test project. No target by default."""
import base64
from http.client import HTTPSConnection
import json
import re
import sys
import time
from uuid import UUID

# Pin the dedicated, reviewed test project in source control. Never infer it from
# a linked project, environment variables, a token, a branch or an input URL.
REHEARSAL_REF = None
PROFILES = ("a", "b", "outside")
# The phase describes an independent expectation, never an instruction to the server.
PHASES = {"first": ("a",), "both": ("a", "b"), "closed": ()}


class Stop(Exception):
    """Fixed messages only. A response, token or identifier must never be logged."""


def require(condition, message):
    if not condition:
        raise Stop(message)


def target():
    require(isinstance(REHEARSAL_REF, str) and re.fullmatch("[a-z]{20}", REHEARSAL_REF),
            "Projet de préproduction dédié non configuré.")
    return REHEARSAL_REF + ".supabase.co"


def expected_profiles(inputs):
    phase = inputs.get("phase", "both")
    require(type(phase) is str and phase in PHASES, "Phase de recette incorrecte.")
    return PHASES[phase]


def validate(inputs, host):
    """Reject accidental non-fixture credentials locally. Only the server authenticates."""
    expected_profiles(inputs)
    require(set(inputs) - {"phase"} == {"project", "publishable", *PROFILES}
            and inputs["project"] == REHEARSAL_REF
            and re.fullmatch(r"sb_publishable_[a-zA-Z0-9_-]{16,128}", inputs["publishable"]),
            "Configuration de recette incorrecte.")
    ids = []
    for name in PROFILES:
        person = inputs[name]
        fields = {"account"} if name == "outside" else {"account", "trainer", "entity", "document"}
        require(set(person) == fields | {"token"}, "Profil de recette incomplet.")
        for field in fields:
            value = person[field]
            require(str(UUID(value)) == value and UUID(value).int, "Identifiant de recette incorrect.")
            ids.append(value)
        token = person["token"]
        require(re.fullmatch(r"[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+", token),
                "Session de recette incorrecte.")
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        require(claims.get("iss") == "https://" + host + "/auth/v1"
                and claims.get("role") == "authenticated" and claims.get("sub") == person["account"]
                and claims.get("email") == f"billing-{name}@example.invalid"
                and type(claims.get("exp")) is int and claims["exp"] > time.time(),
                "Session expirée ou extérieure à la recette.")
    require(len(ids) == len(set(ids)), "Identités ou témoins de recette confondus.")


def read(connection, path, headers, *, expected_count=None):
    connection.request("GET", path, headers=headers)
    response = connection.getresponse()
    require(response.status == 200 and
            response.getheader("Content-Type", "").split(";")[0] == "application/json",
            "Réponse indisponible ou inattendue.")
    if expected_count is not None:
        require(response.getheader("Cache-Control") == "private, no-store"
                and response.getheader("Referrer-Policy") == "no-referrer"
                and response.getheader("X-Content-Type-Options") == "nosniff",
                "Protection de la réponse financière absente.")
        # Refuse even a correct first row if the complete result is larger.
        require(response.getheader("Content-Range") == ("0-0/1" if expected_count else "*/0"),
                "Nombre de lignes inattendu ou non confirmé.")
    body = response.read(16385)
    require(len(body) <= 16384, "Réponse trop volumineuse.")
    return json.loads(body)


def check_views(query, profiles):
    """Read the SAME resources with alternating identities, without client-side filters."""
    expected = expected_profiles(profiles)
    for name in ("a", "b", "outside", "a"):
        p = profiles[name]

        def check(view, **values):
            rows = [values] if name in expected else []
            require(query(name, view, ",".join(values), len(rows)) == rows,
                    f"Résultat inattendu pour le profil {name} sur {view}.")

        entity = p.get("entity")
        check("pilot_access", account_id=p["account"], trainer_id=p.get("trainer"),
              entity_id=entity, permission="owner")
        check("my_entities", id=entity, permission="owner")
        check("settings", id=entity)
        check("invoice_list", entity_id=entity, id=p.get("document"))


def check_sessions(inputs, auth, rest):
    # Check every identity, including those expected to see zero rows.
    expected_profiles(inputs)
    headers = {}
    for name in PROFILES:
        person = inputs[name]
        session = {"apikey": inputs["publishable"], "Authorization": "Bearer " + person["token"],
                   "Cache-Control": "no-store", "Accept": "application/json"}
        user = auth(session)
        require(user.get("id") == person["account"] and user.get("email") == f"billing-{name}@example.invalid"
                and user.get("role") == "authenticated", "Identité de test non confirmée.")
        headers[name] = {**session, "Accept-Profile": "billing_api", "Prefer": "count=exact"}

    def query(name, view, columns, count):
        return rest(f"/{view}?select={columns}&limit=2", headers[name], count)
    check_views(query, inputs)


def run(inputs):
    host = target()
    validate(inputs, host)
    connection = HTTPSConnection(host, timeout=8)
    try:
        check_sessions(inputs,
                       lambda headers: read(connection, "/auth/v1/user", headers),
                       lambda path, headers, count: read(connection, "/rest/v1" + path, headers, expected_count=count))
    finally:
        connection.close()


def main():
    try:
        target()
        require(len(sys.argv) == 1 and not sys.stdin.isatty(), "Entrée protégée attendue.")
        data = sys.stdin.buffer.read(32769)
        require(len(data) <= 32768, "Entrée trop volumineuse.")
        inputs = json.loads(data)
        run(inputs)
    except Stop as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except Exception:
        # HTTP exceptions or parser messages may contain credentials or response bodies.
        print("Contrôle interrompu. Vérifier les entrées et la disponibilité du service.", file=sys.stderr)
        return 1
    print("Trois comptes fictifs vérifiés. Accès conformes à la phase attendue. "
          f"Comptes autorisés en facturation · {len(expected_profiles(inputs))}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Recover encrypted dossier files and sharing rules after losing the local server."""
import base64
from contextlib import ExitStack, closing
from datetime import date
from http.client import HTTPConnection
from io import BytesIO
import json
import os
from pathlib import Path
import secrets
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4
import zlib

from cryptography.exceptions import InvalidTag
import psycopg

from clean_start import fresh, install_on_blank
from cluster import Cluster, ROOT
from phone_backend import _auth, _register, _request, _rest, _service_roles
from recovery_inventory import inventory
from services.billing.fixture_vault import FixtureVault
from services.dossier.backup.archive import archive_rows
from services.dossier.backup.source import CHUNK, write_archive
from services.dossier.protection import seal, unseal
from test_account_recovery import TRANSIENT
from test_replay import restore_snapshot, snapshot


# Test accounts only. Service credentials are reissued and no pending
# invitations or guest sessions should become active on the new server.
EXCLUDED = ("dossier.sessions", "dossier.challenges", "dossier.mail",
            "dossier.gateway_tokens", "dossier.backup_authorization")


def png(side):
    """Fictitious grayscale scan, uncompressed so the larger file spans two chunks."""
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">IIBBBBB", side, side, 8, 0, 0, 0, 0)
    pixels = (bytes([0]) + bytes([170]) * side) * side
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(pixels, 0)) + chunk(b"IEND", b""))


def rpc(api, channel, headers, body):
    # Local PostgREST only. No Supabase endpoint, redirect or inherited proxy.
    url = urlsplit(api)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port:
        raise ValueError("Local API required")
    with closing(HTTPConnection("127.0.0.1", url.port, timeout=10)) as client:
        client.request("POST", "/rpc/clementplane_dossier_" + channel, json.dumps(body),
                       {"Content-Type": "application/json", **headers})
        response = client.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Local {channel} HTTP {response.status}")
        return json.load(response)


def portal(api, gateway, token, operation, **payload):
    return rpc(api, "portal", {"x-dossier-gateway": gateway, "Authorization": "Bearer " + token},
               {"operation": operation, "payload": payload})


def export(api, credential):
    def call(operation, **params):
        return rpc(api, "backup", {"x-dossier-backup-token": credential}, {"operation": operation, **params})

    stream = BytesIO()
    write_archive(stream, call)
    return stream.getvalue()


def store_offline(directory, stream):
    identity = directory / "operator.key"
    recipient = directory / "recipient"
    archive = directory / "versions.age"
    subprocess.run(["age-keygen", "-o", identity], check=True, capture_output=True, timeout=10)
    public = subprocess.run(["age-keygen", "-y", identity], check=True, capture_output=True, timeout=10)
    recipient.write_bytes(public.stdout)
    subprocess.run(["age", "--encrypt", "--recipients-file", recipient, "--output", archive],
                   input=stream, check=True, capture_output=True, timeout=10)
    return archive, identity


def recover_offline(archive, identity, keys, owner, document, version, output):
    # Exercise the actual offline recovery command with synthetic keys. Keep
    # credentials and child diagnostics out of command lines and test logs.
    script = ROOT / "services/dossier/backup/archive.py"
    args = [sys.executable, script, "recover", archive, "--identity", identity, owner, document, version, output]
    env = {"PATH": os.environ["PATH"], "PYTHONPATH": os.environ.get("PYTHONPATH", ""),
           "DOSSIER_FILE_KEYS": json.dumps(keys), "PYTHONDONTWRITEBYTECODE": "1"}
    return subprocess.run(args, env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=15).returncode


def activate(pg):
    portal_key, backup_key = secrets.token_hex(32), secrets.token_hex(32)
    with pg.connect() as conn:
        conn.execute("insert into dossier.gateway_tokens values ('portal',sha256(convert_to(%s,'UTF8')))",
                     (portal_key,))
        conn.execute("insert into dossier.backup_authorization(fingerprint) values (sha256(convert_to(%s,'UTF8')))",
                     (backup_key,))
    return portal_key, backup_key


def connect(stack, pg, accounts, auth_password=None):
    jwt = secrets.token_urlsafe(48)
    enroll = auth_password is None
    auth_password, rest_password = _service_roles(pg, auth_password)
    if enroll:
        with ExitStack() as signup:
            url = _auth(signup, pg, auth_password, jwt, signup=True)
            for name in ("Alex", "Sam", "Camille"):
                account = {"email": name.lower() + "@example.invalid", "password": secrets.token_urlsafe(24)}
                _register(url, account, name)
                accounts.append(account)
    auth = _auth(stack, pg, auth_password, jwt, signup=False)
    sessions = [_request(auth, "/token?grant_type=password", data=account) for account in accounts]
    tokens = [s["access_token"] for s in sessions]
    api = _rest(stack, pg, rest_password, jwt, tokens[0], expected_numbers=())
    return api, tokens, [s["user"]["id"] for s in sessions]


@unittest.skipUnless(os.environ.get("BILLING_TEST_GOTRUE") and os.environ.get("BILLING_TEST_POSTGREST"),
                     "Configurer GoTrue et PostgREST de recette")
class AuxiliaryFileRecoveryTest(unittest.TestCase):
    def test_loss_of_server_with_shared_document_and_rotated_keys(self):
        accounts = []
        doc, old, current, org, share = [str(uuid4()) for _ in range(5)]
        files = {old: png(16), current: png(768)}
        self.assertGreater(len(files[current]), CHUNK)
        keys = {kid: base64.b64encode(os.urandom(32)).decode() for kid in ("first", "second")}
        agreement = secrets.token_hex(32)
        recipient = {"org": org, "share": share}
        with TemporaryDirectory() as external, closing(
                FixtureVault(Path(external) / "sealed.sqlite", os.urandom(32))) as vault:
            with fresh() as (source, conn), ExitStack() as stack:
                original = source.base
                install_on_blank(source, conn)
                api, (alex, _, manager), users = connect(stack, source, accounts)
                conn.execute("""insert into public.trainers(id,user_id,prenom,nom)
                    values (gen_random_uuid(),%s,'Alex','Exemple'),(gen_random_uuid(),%s,'Sam','Exemple')""",
                             (users[0], users[1]))
                conn.execute("insert into public.organizations(id,name,slug) values (%s,'OF fictif','of-fictif')", (org,))
                conn.execute("""insert into public.organization_members(organization_id,user_id,role,status)
                    values (%s,%s,'owner','active')""", (org, users[2]))
                conn.execute("""insert into public.organization_trainers(organization_id,trainer_id)
                    select %s,id from public.trainers where user_id=%s""", (org, users[0]))
                gateway, backup = activate(source)
                portal(api, gateway, alex, "accept-agreement", agreement=agreement, sha256=agreement, accepted=True)
                for version, kid, previous in ((old, "first", None), (current, "second", old)):
                    with patch.dict(os.environ, DOSSIER_FILE_KEYS=json.dumps(keys), DOSSIER_CURRENT_KEY_ID=kid):
                        key_id, envelope = seal(doc, version, "image/png", files[version])
                    portal(api, gateway, alex, "upload-save", agreement=agreement, doc=doc, request=version,
                           previous=previous, recipients=[], notify=[], kind="diplome", title="Diplôme fictif",
                           note="Note privée", expiry_mode="unknown", mime="image/png", key_id=key_id,
                           envelope=base64.b64encode(envelope).decode())
                portal(api, gateway, alex, "share", org=org, docs=[doc], request=share, target_hash=secrets.token_hex(32))
                self.assertEqual(len(portal(api, gateway, manager, "contents", **recipient)), 1)
                archive, identity = store_offline(Path(external), export(api, backup))
                before = inventory(source)
                self.assertEqual(before["dossier", "mail"][0], 1)
                vault.archive("lab", "server", date.today(), snapshot(source, *TRANSIENT, *EXCLUDED))

            self.assertFalse(original.exists())
            decrypted = subprocess.run(["age", "--decrypt", "--identity", identity, archive],
                                       capture_output=True, check=True, timeout=10)
            rows = list(archive_rows(BytesIO(decrypted.stdout)))
            self.assertCountEqual([row["version"] for row in rows], files)
            for version, expected in files.items():
                output = Path(external) / (version + ".png")
                for owner, keyring in ((users[1], keys), (users[0], {})):
                    self.assertNotEqual(recover_offline(archive, identity, keyring, owner, doc, version, output), 0)
                    self.assertFalse(output.exists())
                self.assertEqual(recover_offline(archive, identity, keys, users[0], doc, version, output), 0)
                self.assertTrue(output.read_bytes() == expected, "Recovered offline file differs")
                # A second recovery must leave an operator's existing file alone.
                output.write_bytes(b"keep")
                self.assertNotEqual(recover_offline(archive, identity, keys, users[0], doc, version, output), 0)
                self.assertEqual(output.read_bytes(), b"keep")

            target = Cluster()
            self.addCleanup(target.close)
            target.start()
            _, password = restore_snapshot(target, vault.restore("lab", "server"))

        after = inventory(target)
        self.assertEqual(before.keys(), after.keys())
        for key in before:
            if ".".join(key) in EXCLUDED:
                self.assertEqual(after[key][0], 0, key)
            else:
                self.assertEqual(before[key], after[key], key)

        with ExitStack() as stack:
            api, (alex, sam, manager), recovered = connect(stack, target, accounts, password)
            self.assertEqual(recovered, users)
            new_gateway, new_backup = activate(target)
            with self.assertRaisesRegex(RuntimeError, r"HTTP 403$"):
                portal(api, gateway, alex, "history", doc=doc)
            with self.assertRaisesRegex(RuntimeError, r"HTTP 401$"):
                export(api, backup)
            with self.assertRaisesRegex(RuntimeError, r"HTTP 401$"):
                export(api, new_gateway)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege), target.connect(
                    role="authenticated", user=users[0]) as conn:
                conn.execute("select bytes from dossier.versions")
            self.assertTrue(list(archive_rows(BytesIO(export(api, new_backup)))) == rows, "Export contents differ")
            [visible] = portal(api, new_gateway, manager, "contents", **recipient)
            self.assertNotIn("note", visible)
            self.assertEqual(visible["version_id"], current)
            for row in rows:
                version = row["version"]
                self.assertEqual((row["owner"], row["document"], row["current_version"]), (users[0], doc, current))
                found = portal(api, new_gateway, alex, "file", doc=doc, version=version)
                self.assertTrue(found == {k: row[k] for k in ("key_id", "mime", "envelope")}, "Envelope differs")
                envelope = base64.b64decode(found["envelope"], validate=True)
                args = (found["key_id"], doc, version, found["mime"])
                with patch.dict(os.environ, DOSSIER_FILE_KEYS="{}"), self.assertRaises(KeyError):
                    unseal(*args, envelope)
                with patch.dict(os.environ, DOSSIER_FILE_KEYS=json.dumps(keys)):
                    self.assertTrue(unseal(*args, envelope) == files[version], "Restored file differs")
                    wrong_key = "first" if version == current else "second"
                    with self.assertRaises(InvalidTag):
                        unseal(wrong_key, doc, version, found["mime"], envelope)
                    with self.assertRaises(InvalidTag):
                        unseal(*args, envelope[:-1] + bytes([envelope[-1] ^ 1]))
                with self.assertRaisesRegex(RuntimeError, r"HTTP 404$"):
                    portal(api, new_gateway, sam, "file", doc=doc, version=version)
            with self.assertRaisesRegex(RuntimeError, r"HTTP 404$"):
                portal(api, new_gateway, manager, "file", doc=doc, version=old, **recipient)
            shared = dict(doc=doc, version=current, **recipient)
            with self.assertRaisesRegex(RuntimeError, r"HTTP 404$"):
                portal(api, new_gateway, sam, "file", **shared)
            delivered = portal(api, new_gateway, manager, "file", **shared)
            self.assertTrue(delivered == portal(api, new_gateway, alex, "file", doc=doc, version=current),
                            "Shared file differs")
            portal(api, new_gateway, alex, "revoke", share=share)
            with self.assertRaisesRegex(RuntimeError, r"HTTP 404$"):
                portal(api, new_gateway, manager, "file", **shared)

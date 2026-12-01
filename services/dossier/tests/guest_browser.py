"""Exercise the guest bundle and HTTPS proxy on loopback with a disposable mail transport."""
import base64
import hashlib
import json
import os
import re
import socket
import ssl
import subprocess
import tempfile
import time
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx

from acceptance import DossierTest, ROOT, SERVICE, api, pdf_sample, worker
from organization_browser import serve_local


def open_https(stack, directory, *, member_routes=False):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"https://127.0.0.1:{port}"
    stack.enter_context(patch.dict(os.environ, DOSSIER_GUEST_ORIGIN=origin))
    stack.enter_context(patch.object(api, "GUEST_ORIGIN", origin))
    backend = serve_local(stack, api.app)
    cert, key = directory / "test.crt", directory / "test.key"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
                    "-keyout", key, "-out", cert], check=True, stderr=subprocess.DEVNULL)
    pub = subprocess.check_output(["openssl", "x509", "-in", cert, "-pubkey", "-noout"])
    spki = subprocess.check_output(["openssl", "pkey", "-pubin", "-outform", "DER"], input=pub)
    pin = base64.b64encode(hashlib.sha256(spki).digest()).decode()

    subprocess.run([ROOT / "node_modules/.bin/vite", "build", "--config",
                    SERVICE / "recette/vite.guest.config.mjs", "--outDir", directory / "site"],
                   cwd=ROOT, check=True, env=dict(os.environ, VITE_DOSSIER_ENABLED="true", VITE_DOSSIER_API=origin))
    template = (SERVICE / "recette/nginx-guest.conf.template").read_text()
    settings = dict(HTTPS_LISTEN=f"127.0.0.1:{port}", HTTPS_EXTRA_LISTEN="", GUEST_HOST="127.0.0.1",
                    TLS_CERT="/trial/test.crt", TLS_KEY="/trial/test.key", GUEST_ROOT="/trial/site", API_PORT=str(backend))
    for name, value in settings.items():
        template = template.replace("${DOSSIER_" + name + "}", value)
    if "${DOSSIER_" in template:
        raise ValueError("Paramètre HTTPS manquant")
    (directory / "guest.conf").write_text(template)
    directory.chmod(0o755)  # Nginx workers must be able to traverse the mounted static directory.
    name = "cp-guest-https-" + uuid4().hex[:12]
    member_mount = (["-v", f"{SERVICE}/nginx-member-routes.conf:/etc/nginx/dossier-enabled/members.conf:ro"]
                    if member_routes else [])
    subprocess.run(["docker", "run", "--detach", "--rm", "--name", name, "--network", "host",
                    "--read-only", "--tmpfs", "/var/run", "--tmpfs", "/var/cache/nginx",
                    "-v", f"{directory}:/trial:ro", "-v", f"{directory}/guest.conf:/etc/nginx/conf.d/default.conf:ro", *member_mount,
                    "--entrypoint", "nginx", "nginx:stable-alpine", "-g", "daemon off;"], check=True)
    stack.callback(subprocess.run, ["docker", "stop", "-t", "2", name], stdout=subprocess.DEVNULL)
    tls = ssl.create_default_context(cafile=str(cert))
    with httpx.Client(base_url=origin, verify=tls, trust_env=False, timeout=3) as client:
        for _ in range(50):
            try:
                response = client.get("/dossier-invite.html")
                response.raise_for_status()
                break
            except httpx.ConnectError:
                time.sleep(0.1)
        else:
            raise RuntimeError("La passerelle HTTPS de recette est inaccessible")
        assert "no-store" in response.headers["cache-control"]
        if not member_routes:
            assert client.post("/v1/upload", json={}).status_code == 404
    return origin, pin, tls


class GuestInvitationScenario:
    def test_https_invitation(self):
        self.req("upload", self.b)
        share = self.share(guest=True)
        mailbox = share + "@example.invalid"
        expected = hashlib.sha256(base64.b64decode(self.b["file"])).hexdigest()
        with ExitStack() as stack:
            directory = Path(stack.enter_context(tempfile.TemporaryDirectory()))
            origin, pin, _ = open_https(stack, directory)
            stack.enter_context(patch.dict(os.environ, DOSSIER_MAIL_MODE="test",
                                            DOSSIER_TEST_MAILBOXES=mailbox, BREVO_API_KEY="fixture"))
            def receive(subject):
                with patch.object(worker.httpx, "post", return_value=httpx.Response(201)) as transport:
                    self.assertTrue(worker.process_one())
                    transport.assert_called_once()
                    envelope = transport.call_args.kwargs["json"]
                    self.assertEqual(envelope["to"], [{"email": mailbox, "contactPixelTrackingConsent": False}])
                    self.assertEqual(envelope["subject"], subject)
                    return envelope["textContent"]

            invitation = receive("Invitation à consulter un dossier professionnel").splitlines()[-1]
            self.assertTrue(invitation.startswith(origin + "/dossier-invite.html#"))
            proc = subprocess.Popen(["node", SERVICE / "tests/guest_browser.mjs"],
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
            def stop():
                if proc.poll() is None:
                    proc.kill()
                proc.wait()
                proc.stdin.close()
                proc.stdout.close()
            stack.callback(stop)
            def send(data):
                print(json.dumps(data), file=proc.stdin, flush=True)
            send(dict(invitation=invitation, pin=pin, digest=expected))
            self.assertEqual(proc.stdout.readline().strip(), "code")
            message = receive("Votre code Clementplane")
            codes = re.findall(r"\b[0-9]{8}\b", message)
            self.assertEqual(len(codes), 1)
            send(codes[0])
            self.assertEqual(proc.stdout.readline().strip(), "revoke")
            self.req("revoke", {"share": share})
            send("revoked")
            self.assertEqual(proc.wait(timeout=45), 0)
            self.assertFalse(worker.process_one())

class GuestBrowser(GuestInvitationScenario, DossierTest):
    def test_member_gateway(self):
        with ExitStack() as stack:
            directory = Path(stack.enter_context(tempfile.TemporaryDirectory()))
            origin, _, tls = open_https(stack, directory, member_routes=True)
            web = api.ORIGIN
            client = stack.enter_context(httpx.Client(base_url=origin, verify=tls, trust_env=False, timeout=30))
            owner = {"Origin": web, "Authorization": "Bearer " + str(self.owner)}
            manager = {"Origin": web, "Authorization": "Bearer " + str(self.of)}
            preflight = client.options("/v1/upload", headers={
                "Origin": web, "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization, content-type",
            })
            self.assertEqual(preflight.status_code, 200)
            self.assertEqual(preflight.headers["access-control-allow-origin"], web)
            pdf = pdf_sample(pages=85)
            upload = {**self.b, "file": base64.b64encode(pdf).decode()}
            self.assertGreater(len(upload["file"]), 8192)
            receipt = client.post("/v1/upload", headers=owner, json=upload)
            self.assertEqual(receipt.status_code, 200)
            self.assertEqual(receipt.json()["id"], self.doc)
            self.assertIn("no-store", receipt.headers["cache-control"])
            self.assertEqual(receipt.headers["access-control-allow-origin"], web)

            share = str(uuid4())
            org = str(self.org)
            self.assertEqual(client.post("/v1/share", headers=owner, json={
                "request": share, "docs": [self.doc], "org": org,
            }).status_code, 200)
            with worker.database() as db:
                envelope = worker.message(db, {"kind": "invite", "share_id": share})
                self.assertEqual(envelope[2].splitlines()[-1], web + "/dossiers-recus")
            inbox = client.post("/v1/inbox", headers=manager, json={"org": org})
            self.assertEqual([entry["id"] for entry in inbox.json()], [share])
            target = {"org": org, "share": share, "doc": self.doc, "version": self.version, "download": True}
            download = client.post("/v1/file", headers=manager, json=target)
            self.assertEqual(download.content, pdf)
            self.assertEqual(client.post("/v1/revoke", headers=owner, json={"share": share}).status_code, 200)
            self.assertEqual(client.post("/v1/file", headers=manager, json=target).status_code, 404)
            self.assertEqual(client.post("/v1/overview", headers={"Origin": web}, json={}).status_code, 401)
            self.assertEqual(client.post("/v1/overview", headers={**owner, "Origin": origin}, json={}).status_code, 403)


if __name__ == "__main__":
    cases = ["GuestBrowser.test_https_invitation", "GuestBrowser.test_member_gateway"]
    if os.getenv("DOSSIER_TEST_GATEWAY") == "1":
        from private_gateway import GatewayTest

        class PrivateGuestBrowser(GuestInvitationScenario, GatewayTest):
            pass

        cases.append("PrivateGuestBrowser.test_https_invitation")
    unittest.main(defaultTest=cases, verbosity=2)

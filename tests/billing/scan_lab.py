"""One isolated clamd using local test rules or supplied official CVDs.

The default test NDB has no timestamp. Only its VERSION date is scripted.
With official definitions neither the rules nor the clock are simulated.
This lab never downloads updates or uses a running scanner.
"""
import ast
import asyncio
from contextlib import ExitStack
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from http.client import HTTPConnection
import socket
from threading import Thread

import uvicorn

from cluster import ROOT
from services.billing.evidence import Refusal, _Socket, scan_over
from services.dossier import scanner

MARKER = b"CLEMENTPLANE-RECETTE-AV-20261222"


class ScannerLab:
    def __init__(self):
        self.stack = ExitStack()
        self.process = None
        self.verdicts = []
        self.age = None
        self.local_tcp = os.environ.get("BILLING_TEST_CLAMD_LOOPBACK") == "1"
        self.definitions = os.environ.get("BILLING_TEST_CLAM_DEFINITIONS")
        self.official = self.definitions is not None
        if self.official and not os.environ.get("BILLING_TEST_CLAMD"):
            raise RuntimeError("Official checks require a local BILLING_TEST_CLAMD executable")

    def install_definitions(self, db):
        if not self.official:
            (db / "trial.ndb").write_text("Clementplane.Recette:0:*:" + MARKER.hex() + "\n")
            return
        folder = Path(self.definitions)
        if not folder.is_absolute() or not folder.is_dir():
            raise RuntimeError("Expected an absolute directory of official ClamAV databases")
        for name in ("daily.cvd", "main.cvd", "bytecode.cvd"):
            source = folder / name
            if source.is_symlink() or not source.is_file() or source.stat().st_size <= 512:
                raise RuntimeError(f"Missing or incomplete ClamAV database: {name}")
            with source.open("rb") as stream:
                if not stream.read(512).startswith(b"ClamAV-VDB:"):
                    raise RuntimeError(f"Invalid CVD header: {name}")
            shutil.copyfile(source, db / name)

    def __enter__(self):
        try:
            self.folder = Path(self.stack.enter_context(TemporaryDirectory(prefix="cp-av-")))
            db = self.folder / "db"
            db.mkdir()
            self.install_definitions(db)
            path = self.folder / "av.sock"
            config = (ROOT / "services/dossier/clamd.conf").read_text()
            if self.official:
                config += "\nOfficialDatabaseOnly yes\n"
            config = config.replace("/var/lib/clamav", str(db)).replace("TemporaryDirectory /tmp",
                                                                       f"TemporaryDirectory {self.folder}")
            if self.local_tcp:
                # The local development sandbox can prohibit Unix sockets.
                # Docker CI uses the normal private socket, with networking off.
                with socket.socket() as test:
                    test.bind(("127.0.0.1", 0))
                    port = test.getsockname()[1]

                async def loopback(host, default):
                    if (host, default) != ("127.0.0.1", 3310):
                        raise RuntimeError("Unexpected clamd endpoint")
                    return await asyncio.open_connection("127.0.0.1", port)

                # Only this scanner instance uses the temporary TCP port.
                transport = SimpleNamespace(**vars(asyncio))
                transport.open_connection = loopback
                self.stack.enter_context(patch.object(scanner, "asyncio", transport))
                config = config.replace("LocalSocket /run/dossier/clamd.sock\nLocalSocketMode 660\nFixStaleSocket yes",
                                        f"TCPAddr 127.0.0.1\nTCPSocket {port}")
            else:
                config = config.replace("/run/dossier/clamd.sock", str(path))
            if "/run/dossier" in config or "/var/lib/clamav" in config:
                raise RuntimeError("Unexpected clamd template")
            self.config = self.folder / "clamd.conf"
            self.config.write_text(config)
            self.stack.enter_context(patch.dict(os.environ, CLAMD_SOCKET="" if self.local_tcp else str(path)))
            self.stack.callback(self.stop)
            self.start()
            real = scanner.clamd

            async def date_fixture(command, data=b""):
                response = await real(command, data)
                if (not self.official and command == b"VERSION" and self.age is not None
                        and response.startswith(b"ClamAV ")):
                    stamp = datetime.now(timezone.utc) - self.age
                    return response.split(b"/", 1)[0] + b"/1/" + stamp.strftime("%a %b %d %H:%M:%S %Y").encode()
                if command == b"INSTREAM":
                    self.verdicts.append(response)
                return response

            self.stack.enter_context(patch.object(scanner, "clamd", date_fixture))
            self.serve_parser()
            return self
        except BaseException:
            self.stack.close()
            raise

    def serve_parser(self):
        # Exercise the actual HTTP request, including the private Unix socket
        # in Docker. The local sandbox uses a disposable loopback listener.
        if self.local_tcp:
            sock = self.stack.enter_context(socket.socket())
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            self.connect = lambda: HTTPConnection("127.0.0.1", port, timeout=36)
        else:
            path = str(self.folder / "validator.sock")
            sock = self.stack.enter_context(socket.socket(socket.AF_UNIX))
            sock.bind(path)
            self.connect = lambda: _Socket(path)
        server = uvicorn.Server(uvicorn.Config(scanner.app, log_level="error", access_log=False,
                                                ws="none", proxy_headers=False, lifespan="off"))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()

        def shutdown():
            server.should_exit = True
            thread.join(timeout=10)
            if thread.is_alive():
                raise RuntimeError("Parser still running")
        self.stack.callback(shutdown)
        for _ in range(100):
            if server.started:
                return
            time.sleep(.05)
        raise RuntimeError("Private parser did not start")

    def start(self):
        if self.process is not None:
            raise RuntimeError("Scanner already running")
        env = {"PATH": "/usr/sbin:/usr/bin:/bin", "TZ": "UTC", "LC_ALL": "C"}
        if os.environ.get("BILLING_TEST_CLAMD_LIB"):
            env["LD_LIBRARY_PATH"] = os.environ["BILLING_TEST_CLAMD_LIB"]
        self.process = subprocess.Popen([os.environ["BILLING_TEST_CLAMD"], "-F", "-c", self.config],
                                        cwd=self.folder, env=env, stdin=subprocess.DEVNULL,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(1200 if self.official else 120):
            if self.process.poll() is not None:
                break
            try:
                if asyncio.run(asyncio.wait_for(scanner.clamd(b"PING"), 2)) == b"PONG":
                    if self.official:
                        try:
                            asyncio.run(scanner.check_signatures())
                        except (ValueError, OSError) as exc:
                            raise RuntimeError("Official ClamAV signatures not current or unreadable") from exc
                    return
            except OSError:
                pass
            time.sleep(.05)
        raise RuntimeError("Private clamd did not start")

    def stop(self):
        if self.process is not None:
            if self.process.poll() is None:
                self.process.terminate()
                try:
                    self.process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait(timeout=5)
            self.process = None

    def __exit__(self, *_):
        self.stack.close()

    def scan(self, data, kind):
        return scan_over(self.connect(), data, kind)

    def check_eicar(self):
        """Require a new antivirus detection, never just a format rejection."""
        source = ROOT / "services/dossier/tests/acceptance.py"
        tree = ast.parse(source.read_text(encoding="utf-8"))
        [marker] = [node.value for node in ast.walk(tree) if isinstance(node, ast.Constant)
                    and isinstance(node.value, bytes) and b"EICAR-STANDARD-" in node.value]
        previous = len(self.verdicts)
        try:
            self.scan(marker, "application/pdf")
        except Refusal as exc:
            if (exc.status == 422 and len(self.verdicts) == previous + 1
                    and b"eicar" in self.verdicts[-1].lower() and self.verdicts[-1].endswith(b" FOUND")):
                return
        raise AssertionError("Expected ClamAV to detect the harmless EICAR reference")

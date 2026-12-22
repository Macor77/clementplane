"""One real, isolated clamd with a harmless local recognition rule.

There are NO production definitions here. The custom NDB has no built-in
timestamp. Only the VERSION date is scripted, independently of the real
INSTREAM verdict and of the real document parser.
"""
import asyncio
from contextlib import ExitStack
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from http.client import HTTPConnection
import socket
from threading import Thread

import uvicorn

from cluster import ROOT
from services.billing.evidence import _Socket, scan_over
from services.dossier import scanner

MARKER = b"CLEMENTPLANE-RECETTE-AV-20261222"


class ScannerLab:
    def __init__(self):
        self.stack = ExitStack()
        self.process = None
        self.verdicts = []
        self.age = None
        self.local_tcp = os.environ.get("BILLING_TEST_CLAMD_LOOPBACK") == "1"

    def __enter__(self):
        try:
            self.folder = Path(self.stack.enter_context(TemporaryDirectory(prefix="cp-av-")))
            db = self.folder / "db"
            db.mkdir()
            (db / "trial.ndb").write_text("Clementplane.Recette:0:*:" + MARKER.hex() + "\n")
            path = self.folder / "av.sock"
            config = (ROOT / "services/dossier/clamd.conf").read_text()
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
                if command == b"VERSION" and self.age is not None and response.startswith(b"ClamAV "):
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
        for _ in range(120):
            if self.process.poll() is not None:
                break
            try:
                if asyncio.run(asyncio.wait_for(scanner.clamd(b"PING"), 2)) == b"PONG":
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

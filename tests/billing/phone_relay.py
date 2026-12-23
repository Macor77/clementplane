"""One private binary pipe. Only the host accepts TCP, only the guest dials the lab."""
from contextlib import suppress
from io import BytesIO
import os
from pathlib import Path
from queue import Empty, Queue
import socket
import struct
import sys
import tarfile
from tempfile import TemporaryDirectory
from threading import Lock, Thread

HEADER = struct.Struct("!II")
CHUNK = 64 * 1024
OPEN = CHUNK + 1
MAX_STREAMS = 24
LOOPBACK = "127.0.0.1"


class Relay:
    """Forward raw bytes including Host, Origin and duplicate headers, without logging."""
    def __init__(self, reader, writer):
        self.reader, self.writer = reader, writer
        self.lock = Lock()
        self.sockets = {}
        self.replies = Queue()

    def send(self, key, data=b"", *, opening=False):
        with self.lock:
            self.writer.write(HEADER.pack(key, OPEN if opening else len(data)) + data)
            self.writer.flush()

    def drop(self, key):
        sock = self.sockets.pop(key, None)
        if sock:
            with suppress(OSError):
                sock.shutdown(socket.SHUT_RDWR)
            sock.close()

    def attach(self, key, sock, *, opening=False):
        def forward():
            try:
                while data := sock.recv(CHUNK):
                    self.send(key, data)
            except (OSError, ValueError):
                pass
            finally:
                self.drop(key)
                with suppress(OSError, ValueError):
                    self.send(key)  # EOF, never another HTTP request on a closed stream.

        sock.settimeout(30)
        self.sockets[key] = sock
        if opening:
            # A refusal can arrive on the reader thread before send returns.
            # Register first, but don't forward any bytes ahead of OPEN.
            self.send(key, opening=True)
            if key not in self.sockets:
                return
        Thread(target=forward, daemon=True).start()

    def accept(self, listener):
        key = 0
        try:
            while True:
                sock, _ = listener.accept()
                if len(self.sockets) >= MAX_STREAMS:
                    sock.close()
                    continue
                key += 1
                try:
                    self.attach(key, sock, opening=True)
                except (OSError, ValueError):
                    self.sockets.pop(key, None)
                    sock.close()
                    return
        except OSError:
            return

    def read(self, server=None):
        try:
            while frame := self.reader.read(HEADER.size):
                key, size = HEADER.unpack(frame)
                if size == OPEN and key and server and key not in self.sockets:
                    # The host may have freed a slot before its EOF reaches us.
                    # A busy or unreachable listener refuses only this stream.
                    if len(self.sockets) >= MAX_STREAMS:
                        self.send(key)
                        continue
                    try:
                        sock = socket.create_connection((LOOPBACK, server.server_port), timeout=5)
                    except OSError:
                        self.send(key)
                        continue
                    self.attach(key, sock)
                    continue
                if size > CHUNK:
                    raise ValueError("Trame invalide")
                data = self.reader.read(size)
                if len(data) != size:
                    raise ValueError("Trame incomplète")
                if not key:
                    # Control channel is never addressable by a browser connection.
                    if server:
                        if data not in (b"s", b"r"):
                            raise ValueError("Commande invalide")
                        server.backend.seat(data == b"r")
                        self.send(0, data)
                    else:
                        self.replies.put(data)
                elif not data:
                    self.drop(key)
                elif sock := self.sockets.get(key):
                    try:
                        sock.sendall(data)
                    except OSError:
                        self.drop(key)
        finally:
            for key in list(self.sockets):
                self.drop(key)
            self.replies.put(None)

    def expect(self, command, timeout=10):
        try:
            if self.replies.get(timeout=timeout) == command:
                return
        except Empty:
            pass
        raise RuntimeError("Le serveur local ne répond pas. Ferme l’essai et vérifie Docker Desktop.")

    def seat(self, enabled):
        data = b"r" if enabled else b"s"
        self.send(0, data)
        self.expect(data)


def load_sources(stream, root):
    size, = struct.unpack("!I", stream.read(4))
    if not 0 < size <= 16 * 1024 * 1024:
        raise ValueError("Taille de l’archive incorrecte")
    with tarfile.open(fileobj=BytesIO(stream.read(size)), mode="r:") as archive:
        for entry in archive:
            path = Path(entry.name)
            if not entry.isfile() or path.is_absolute() or ".." in path.parts:
                raise ValueError("Source non autorisée")
            target = root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.extractfile(entry).read())
    (root / "node_modules").symlink_to(Path(__file__).resolve().parents[2] / "node_modules")
    sys.path.insert(0, str(root / "tests/billing"))


if __name__ == "__main__":
    # Keep stdout exclusively for the protocol, including during child startup.
    output = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)
    with output, TemporaryDirectory() as folder:
        load_sources(sys.stdin.buffer, Path(folder))
        import phone_lab
        with phone_lab.serve(0, relayed=True) as lab:
            phone_lab.check_origin(lab)
            relay = Relay(sys.stdin.buffer, output)
            relay.send(0, b"ready")
            relay.read(lab)

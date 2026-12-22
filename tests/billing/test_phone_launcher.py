"""Offline checks for the Docker boundary, without a Docker daemon or USB device."""
from io import BytesIO
import os
import re
import socket
import struct
import subprocess
import tarfile
import unittest
from unittest.mock import Mock, patch

import phone_launcher as launch
from phone_relay import HEADER, OPEN, Relay


class PhoneLauncherTest(unittest.TestCase):
    def test_only_local_docker_and_no_host_mounts_or_publication(self):
        image = b"sha256:" + b"a" * 64
        replies = [subprocess.CompletedProcess([], 0, stdout=data) for data in (b"linux/amd64", image)]
        with patch.dict(os.environ, {"DOCKER_HOST": "tcp://invalid.example", "BUILDX_BUILDER": "remote"}), \
                patch("shutil.which", return_value="/tools/docker"), patch("subprocess.run", side_effect=replies) as run:
            command, env = launch.docker_command()
        self.assertNotIn("DOCKER_HOST", env)
        self.assertNotIn("BUILDX_BUILDER", env)
        self.assertIn(command[2], ("unix:///var/run/docker.sock", "npipe:////./pipe/docker_engine"))
        self.assertEqual(command[command.index("--network")+1], "none")
        self.assertEqual(command[command.index("--user")+1], "postgres")
        self.assertIn("--log-driver=none", command)
        self.assertIn("--read-only", command)
        self.assertIn("--rm", command)
        self.assertFalse({"--mount", "--volume", "-v", "-p", "--publish", "--privileged", "--device"} & set(command))
        self.assertEqual(command[-1], image.decode())
        build = run.call_args_list[1]
        self.assertEqual(build.args[0][-1], "-")
        with tarfile.open(fileobj=BytesIO(build.kwargs["input"])) as archive:
            self.assertCountEqual(archive.getnames(), ["package.json", "package-lock.json",
                                                       "tests/billing/phone.Dockerfile", "tests/billing/phone_relay.py"])
        with tarfile.open(fileobj=BytesIO(launch.bundle(launch.SOURCES))) as archive:
            self.assertIn("tests/billing/phone_backend.py", archive.getnames())
            for entry in archive:
                self.assertTrue(entry.isfile())
                self.assertNotRegex(entry.name, r"(^|/)\.|node_modules|\.pem$|\.key$|\.zip$")

    def test_same_checked_binaries_as_backend_lab(self):
        folder = launch.ROOT / "tests/billing"
        expected = re.findall(r"[a-f0-9]{64}  /tmp/.*?\.tar\.xz", (folder / "Dockerfile").read_text())
        self.assertEqual(len(expected), 2)
        for checksum in expected:
            self.assertIn(checksum, (folder / "phone.Dockerfile").read_text())

    def test_busy_port_does_not_start_a_container(self):
        with socket.socket() as other, patch("subprocess.Popen") as docker:
            other.bind(("127.0.0.1", 0))
            other.listen()
            with patch.object(launch, "PORT", other.getsockname()[1]), self.assertRaisesRegex(RuntimeError, "indisponible"):
                with launch.serve([], {}):
                    self.fail("Port occupé")
            docker.assert_not_called()

    def test_host_refuses_connect_requests_from_guest(self):
        for frame in (HEADER.pack(1, OPEN), HEADER.pack(1, 10)+b"a", struct.pack("!II", 0, OPEN+1)):
            with self.assertRaises(ValueError), patch("socket.create_connection") as connect:
                Relay(BytesIO(frame), BytesIO()).read()
            connect.assert_not_called()

    def test_guest_refuses_only_the_failed_stream_and_keeps_serving(self):
        control = HEADER.pack(0, 1) + b"r"
        request = (HEADER.pack(25, OPEN) + HEADER.pack(25, 1) + b"x"
                   + HEADER.pack(1, 2) + b"ok" + control)
        for count in (1, 24):
            with self.subTest(active=count), patch("socket.create_connection", side_effect=TimeoutError) as dial:
                server = Mock(server_port=1234)
                relay = Relay(BytesIO(request), BytesIO())
                relay.sockets = {k: Mock() for k in range(1, count + 1)}
                first = relay.sockets[1]
                relay.read(server)
                self.assertEqual(dial.call_count, int(count < 24))
                first.sendall.assert_called_once_with(b"ok")
                server.backend.seat.assert_called_once_with(True)
                self.assertEqual(relay.writer.getvalue(), HEADER.pack(25, 0) + control)

    def test_guest_rejects_reserved_and_duplicate_streams(self):
        for key in (0, 1):
            relay = Relay(BytesIO(HEADER.pack(key, OPEN)), BytesIO())
            relay.sockets[1] = Mock()
            with self.assertRaises(ValueError), patch("socket.create_connection") as dial:
                relay.read(Mock())
            dial.assert_not_called()

    def test_host_handles_guest_eof_before_open_returns(self):
        sock, listener = Mock(), Mock()
        listener.accept.side_effect = [(sock, None), OSError()]
        relay = Relay(BytesIO(), Mock())
        # Model the receiver handling a refusal before the OPEN write returns.
        relay.writer.write.side_effect = lambda frame: relay.drop(1)
        with patch("phone_relay.Thread") as thread:
            relay.accept(listener)
        relay.writer.write.assert_called_once_with(HEADER.pack(1, OPEN))
        sock.close.assert_called_once_with()
        self.assertFalse(relay.sockets)
        thread.assert_not_called()

"""Use a fake adb client and an in-memory operator console. No USB required."""
from contextlib import contextmanager, redirect_stdout
import errno
from io import StringIO
import os
import subprocess
import unittest
from unittest.mock import Mock, patch

import phone_lab
import phone_usb
from phone_lab import serve as serve_local


class Adb:
    def __init__(self):
        self.serial = "PRIVATE_PHONE_SERIAL"
        self.transport = "7"
        self.links = {"tcp:8080": "tcp:8081"}
        self.writes = []
        self.listing = None

    def __call__(self, command, **options):
        assert command[0] == "/tools/adb"
        assert options["timeout"] <= 10 and options["check"]
        assert options["stderr"] == subprocess.DEVNULL and options["stdin"] == subprocess.DEVNULL
        assert not options.get("shell") and "ADB_SERVER_SOCKET" not in options["env"]
        assert "ANDROID_SERIAL" not in options["env"] and "ADB_TRACE" not in options["env"]
        args = command[1:]
        output = ""
        if args == ["devices", "-l"]:
            row = self.serial + "\tdevice usb:1-1 product:Test transport_id:" + self.transport
            output = "List of devices attached\n" + (self.listing if self.listing is not None else row) + "\n\n"
        elif args == ["-d", "get-serialno"] or args == ["-t", self.transport, "get-serialno"]:
            output = self.serial
        elif args[:3] == ["-t", self.transport, "reverse"]:
            operation = args[3:]
            if operation == ["--list"]:
                output = "".join(f"UsbFfs {source} {dest}\n" for source, dest in self.links.items())
            elif operation == ["--no-rebind", "tcp:4279", "tcp:4279"]:
                assert "tcp:4279" not in self.links
                self.writes.append((self.transport, "add"))
                self.links["tcp:4279"] = "tcp:4279"
            elif operation == ["--remove", "tcp:4279"]:
                assert self.links["tcp:4279"] == "tcp:4279"
                self.writes.append((self.transport, "remove"))
                del self.links["tcp:4279"]
            else:
                raise AssertionError("Unexpected adb write")
        else:
            raise AssertionError("Unexpected adb command")
        return subprocess.CompletedProcess(command, 0, stdout=output)


class PhoneUsbTest(unittest.TestCase):
    def setUp(self):
        self.adb = Adb()
        self.console = StringIO()
        self.lab = Mock(origin="http://127.0.0.1:4279")
        self.serving = False

        @contextmanager
        def fake_server(port):
            self.assertEqual(port, 4279)
            self.serving = True
            try:
                yield self.lab
            finally:
                self.serving = False

        def scoped(replacement):
            self.addCleanup(replacement.stop)
            return replacement.start()

        scoped(patch.dict(os.environ, {"ADB_SERVER_SOCKET": "tcp:example.invalid:8000",
                                       "ADB_TRACE": "all", "ANDROID_SERIAL": "other"}))
        self.which = scoped(patch("phone_usb.shutil.which", return_value="/tools/adb"))
        self.call = scoped(patch("phone_usb.subprocess.run", side_effect=self.adb))
        self.origin = scoped(patch("phone_lab.check_origin"))
        self.serve = scoped(patch("phone_lab.serve", side_effect=fake_server))

    def launch(self, *actions, usb=True):
        with patch("builtins.input", side_effect=actions), redirect_stdout(self.console):
            phone_lab.main(["--usb"] if usb else [])
        self.assertFalse(self.serving)
        self.assertNotIn("PRIVATE_PHONE_SERIAL", self.console.getvalue())

    def test_operator_and_normal_close(self):
        self.launch("s", "r", "u", "q")
        self.origin.assert_called_once_with(self.lab)
        self.assertEqual([call.args for call in self.lab.backend.seat.call_args_list], [(False,), (True,)])
        self.assertIn("http://127.0.0.1:4279/connexion", self.console.getvalue())
        self.assertEqual(self.adb.writes, [("7", "add"), ("7", "remove")])
        self.assertEqual(self.adb.links, {"tcp:8080": "tcp:8081"})

    def test_interruption_also_releases_redirect(self):
        self.launch(KeyboardInterrupt())
        self.launch(EOFError())
        self.assertEqual(self.adb.writes, [("7", "add"), ("7", "remove")] * 2)

    def test_no_device_offline_or_multiple_devices(self):
        for listing in ("", "A unauthorized transport_id:5", "B offline transport_id:6",
                        "A device transport_id:1\nB device transport_id:2", "A device transport_id:bad"):
            self.adb.listing = listing
            with self.subTest(listing=listing), self.assertRaises(SystemExit):
                self.launch()
        self.assertEqual(self.adb.writes, [])
        self.serve.assert_not_called()

    def test_manual_mode_does_not_need_adb(self):
        self.which.return_value = None
        with self.assertRaisesRegex(SystemExit, "ADB introuvable"):
            self.launch()
        self.launch("q", usb=False)
        self.call.assert_not_called()
        self.assertIn("Chrome", self.console.getvalue())

    def test_adb_failure_is_sanitized(self):
        self.call.side_effect = subprocess.TimeoutExpired(["adb", self.adb.serial], 10)
        with self.assertRaisesRegex(SystemExit, "Liaison USB") as caught:
            self.launch()
        self.assertNotIn(self.adb.serial, str(caught.exception) + self.console.getvalue())
        self.assertEqual(self.adb.writes, [])

    def test_occupied_ports_never_replaced(self):
        for target in ("tcp:4279", "tcp:8081"):
            self.adb.links["tcp:4279"] = target
            with self.subTest(target=target), self.assertRaisesRegex(SystemExit, "déjà redirigé"):
                self.launch()
            self.assertEqual(self.adb.links["tcp:4279"], target)
        self.serve.assert_not_called()
        with patch("phone_lab.ThreadingHTTPServer", side_effect=OSError(errno.EADDRINUSE, "busy")):
            with self.assertRaisesRegex(SystemExit, "déjà utilisé"):
                with serve_local(4279):
                    self.fail("An occupied local port cannot start the lab")
        self.assertEqual(self.adb.writes, [])

    def test_disconnect_resume_and_reject_wrong_phone(self):
        link = phone_usb.Cable()
        link.connect()
        self.adb.links.pop("tcp:4279")
        self.adb.transport = "9"
        self.adb.serial = "SECOND_DEVICE"
        with self.assertRaisesRegex(phone_usb.UsbError, "changé"):
            link.connect()
        self.adb.serial = "PRIVATE_PHONE_SERIAL"
        link.connect()
        link.close()
        self.assertEqual(self.adb.writes, [("7", "add"), ("9", "add"), ("9", "remove")])

    def test_do_not_remove_changed_redirect(self):
        link = phone_usb.Cable()
        link.connect()
        self.adb.links["tcp:4279"] = "tcp:8181"
        link.close()
        self.assertEqual(self.adb.writes, [("7", "add")])
        self.assertEqual(self.adb.links["tcp:4279"], "tcp:8181")

    def test_existing_link_created_while_building_is_not_adopted(self):
        link = phone_usb.Cable()
        self.adb.links["tcp:4279"] = "tcp:4279"
        with self.assertRaisesRegex(phone_usb.UsbError, "déjà redirigé"):
            link.connect()
        link.close()
        self.assertEqual(self.adb.writes, [])

    def test_unplugged_on_exit_never_selects_another_transport(self):
        def detach(_):
            self.adb.links.clear()
            self.adb.transport = "8"
            self.call.side_effect = subprocess.CalledProcessError(1, ["adb", self.adb.serial])
            return "q"
        with patch("builtins.input", side_effect=detach), redirect_stdout(self.console):
            phone_lab.main(["--usb"])
        self.assertEqual(self.adb.writes, [("7", "add")])
        self.assertIn("Retrait non vérifié", self.console.getvalue())
        self.assertNotIn(self.adb.serial, self.console.getvalue())
        self.assertFalse(self.serving)

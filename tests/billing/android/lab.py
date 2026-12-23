"""Private control pipe. Only the test process can change the fictional pilot seat."""
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from phone_launcher import ROOT, serve, docker_command


def run():
    if os.environ.get("CP_RUNNER_TYPE") != "github-hosted" or os.environ.get("ANDROID_SERIAL") != "emulator-5554":
        raise RuntimeError("Disposable hosted emulator required")
    with serve(*docker_command()) as relay:
        with subprocess.Popen(["node", "tests/billing/android/driver.mjs"],
                              env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "CP_ANDROID_LAB": "temporary"},
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=ROOT) as client:
            try:
                for command in client.stdout:
                    if command not in (b"s\n", b"r\n"):
                        raise RuntimeError("Unknown request")
                    relay.seat(command == b"r\n")
                    client.stdin.write(command)
                    client.stdin.flush()
                if client.wait(timeout=10):
                    raise RuntimeError("Android rehearsal failed")
            finally:
                if client.poll() is None:
                    client.kill()


if __name__ == "__main__":
    run()

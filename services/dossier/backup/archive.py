"""Private, streaming export of dossier versions and offline recovery of one owner's file."""

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID, uuid4

FORMAT = "clementplane-dossier-export-v1"
ARCHIVE_NAME = re.compile(r"dossier-(\d{8}T\d{6}Z)-[0-9a-f]{12}\.age")
def prune(directory, now):
    cutoff = now - timedelta(days=7)
    for path in directory.iterdir():
        match = ARCHIVE_NAME.fullmatch(path.name)
        if match and datetime.strptime(match[1], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc) <= cutoff:
            path.unlink()


def backup(directory, recipient):
    import fcntl

    with (directory / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for partial in directory.glob(".export-*"):
            partial.unlink()
        publish(directory, recipient)


def publish(directory, recipient):
    now = datetime.now(timezone.utc)
    prune(directory, now)
    name = f"dossier-{now:%Y%m%dT%H%M%SZ}-{uuid4().hex[:12]}.age"
    with tempfile.NamedTemporaryFile(dir=directory, prefix=".export-") as output:
        cmd = ["age", "--encrypt", "--recipients-file", str(recipient)]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=output) as encrypt:
            with encrypt.stdin:
                from source import Source, write_archive

                credentials = Path(os.environ["CREDENTIALS_DIRECTORY"])
                source = Source(credentials / "token", os.environ["DOSSIER_BACKUP_API_KEY_FILE"])
                try:
                    write_archive(encrypt.stdin, source.call)
                finally:
                    source.connection.close()
            if encrypt.wait():
                raise ValueError("Archive encryption failed")
        os.fsync(output.fileno())
        os.link(output.name, directory / name)
    # Only a successfully published backup updates the freshness monitor.
    (directory / "last-success").touch(mode=0o600)
    dir_fd = os.open(directory, os.O_DIRECTORY)
    try:
        os.fsync(dir_fd)
    finally:
        os.close(dir_fd)
    print(name)


def archive_rows(stream):
    header = json.loads(stream.readline())
    if header.get("format") != FORMAT:
        raise ValueError("Unknown format")
    count = 0
    for line in stream:
        row = json.loads(line)
        if "versions" in row:
            if row != {"versions": count} or stream.read(1):
                raise ValueError("Invalid archive footer")
            return
        count += 1
        yield row
    raise ValueError("Incomplete archive")


def recover(args):
    record = None
    inventory = []
    cmd = ["age", "--decrypt", "--identity", str(args.identity), str(args.archive.resolve())]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as decrypt:
        with decrypt.stdout:
            for row in archive_rows(decrypt.stdout):
                if row["owner"] != str(args.owner):
                    continue
                if args.action == "list":
                    keys = ("document", "version", "current_version", "version_created", "title", "kind")
                    inventory.append({k: row[k] for k in keys})
                elif row["document"] == str(args.document) and row["version"] == str(args.version):
                    if record is not None:
                        raise ValueError("Duplicate version")
                    record = row
        if decrypt.wait():
            raise ValueError("Archive integrity check failed")

    if args.action == "list":
        data = json.dumps(inventory, ensure_ascii=False, indent=2).encode("utf-8")
    elif record is None:
        raise ValueError("Version not found for this owner")
    else:
        envelope = base64.b64decode(record["envelope"], validate=True)
        if args.envelope_hex:
            data = (envelope.hex() + "\n").encode("ascii")
        else:
            sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
            from protection import unseal

            data = unseal(record["key_id"], record["document"], record["version"],
                          record["mime"], envelope)
    # Verify both encryption layers before opening a destination; fail if it already exists.
    with args.output.open("xb") as output:
        try:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        except OSError:
            output.close()
            args.output.unlink()
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    save = commands.add_parser("backup")
    save.add_argument("directory", type=Path)
    save.add_argument("public_key", type=Path)
    for name in ("list", "recover"):
        restore = commands.add_parser(name)
        restore.add_argument("archive", type=Path)
        restore.add_argument("--identity", type=Path, required=True, help="Local age or SSH recovery key")
        restore.add_argument("owner", type=UUID)
        if name == "recover":
            restore.add_argument("document", type=UUID)
            restore.add_argument("version", type=UUID)
            restore.add_argument("--envelope-hex", action="store_true", help="Export the envelope for the witness verifier")
        restore.add_argument("output", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    if args.action == "backup":
        backup(args.directory, args.public_key)
    else:
        recover(args)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Database exceptions can include names, query data or connection details.
        sys.exit(f"Document backup/recovery failed ({type(error).__name__})")

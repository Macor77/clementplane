"""Fetch bounded pieces of the dedicated export over the Supabase Data API."""

import base64
import hashlib
import http.client
import json
from pathlib import Path

HOST = "hctvkynrgmnxjynbncdi.supabase.co"
RPC = "/rest/v1/rpc/clementplane_dossier_backup"
CHUNK = 524288


class Source:
    def __init__(self, token_path, api_key_path):
        self.headers = {"Content-Type": "application/json", "Accept": "application/json",
                        "apikey": Path(api_key_path).read_text().strip(),
                        "x-dossier-backup-token": Path(token_path).read_text().strip()}
        # Direct HTTPS only. Never forward a backup credential to a redirect.
        self.connection = http.client.HTTPSConnection(HOST, timeout=60)

    def call(self, operation, **params):
        self.connection.request("POST", RPC, json.dumps({"operation": operation, **params}), self.headers)
        reply = self.connection.getresponse()
        if reply.status != 200:
            raise ConnectionError(f"Export API HTTP {reply.status}")
        return json.load(reply)


def write_archive(stream, call):
    snapshot = call("snapshot")
    at = snapshot["snapshot_utc"]
    stream.write(json.dumps({"format": "clementplane-dossier-export-v1", "snapshot_utc": at}).encode() + b"\n")
    signature = hashlib.sha256()
    count = 0
    last = None
    while True:
        page = call("page", as_of=at, after_version=last)
        if not page:
            break
        for row in page:
            version = row["version"]
            if last is not None and version <= last:
                raise ValueError("Invalid archive order")
            if not 29 <= row["size"] <= 5242908:
                raise ValueError("Invalid document size")
            envelope = bytearray()
            for offset in range(0, row["size"], CHUNK):
                part = call("bytes", as_of=at, wanted=version, byte_offset=offset)
                if part is None or part["revision"] != row["revision"]:
                    raise ValueError("Document changed during backup")
                chunk = base64.b64decode(part["data"], validate=True)
                if len(chunk) != min(CHUNK, row["size"] - offset):
                    raise ValueError("Incomplete document")
                envelope.extend(chunk)
            revision = row.pop("revision")
            signature.update(f"{version}:{revision}\n".encode("ascii"))
            row["envelope"] = base64.b64encode(envelope).decode("ascii")
            stream.write(json.dumps(row, ensure_ascii=False).encode("utf-8") + b"\n")
            count += 1
            last = version
    if count != snapshot["versions"] or signature.hexdigest() != snapshot["signature"]:
        raise ValueError("Inventory changed during backup")
    stream.write(json.dumps({"versions": count}).encode() + b"\n")

"""Private Unix socket service. No DB, Auth, Brevo or application credentials here."""

import asyncio
import os
import struct
import sys
from datetime import datetime, timezone
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request, Response

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
slots = asyncio.Semaphore(2)
MAX = 5 << 20


async def clamd(command, data=b""):
    path = os.getenv("CLAMD_SOCKET")
    if path:
        reader, writer = await asyncio.open_unix_connection(path)
    else:
        reader, writer = await asyncio.open_connection("127.0.0.1", 3310)
    try:
        writer.write(b"z" + command + b"\0")
        if command == b"INSTREAM":
            for offset in range(0, len(data), 65536):
                chunk = data[offset : offset + 65536]
                writer.write(struct.pack("!I", len(chunk)) + chunk)
                await writer.drain()
            writer.write(bytes(4))
        await writer.drain()
        return (await reader.readuntil(b"\0"))[:-1]
    finally:
        writer.close()
        await writer.wait_closed()


async def check_signatures():
    version = await asyncio.wait_for(clamd(b"VERSION"), 3)
    stamp = datetime.strptime(
        version.decode("ascii").split("/")[-1].strip(), "%a %b %d %H:%M:%S %Y"
    ).replace(tzinfo=timezone.utc)
    if not 0 <= (datetime.now(timezone.utc) - stamp).total_seconds() <= 48 * 3600:
        raise ValueError()


async def check_antivirus(data):
    verdict = await asyncio.wait_for(clamd(b"INSTREAM", data), 15)
    if verdict.endswith(b" FOUND"):
        raise HTTPException(422)
    if verdict != b"stream: OK":
        raise ValueError()


async def run_validator(data, *arguments):
    proc = await asyncio.create_subprocess_exec(
        sys.executable, "-I", str(Path(__file__).with_name("validator.py")), *arguments,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL, env={},
    )
    result = bytearray()
    try:
        async with asyncio.timeout(12):
            proc.stdin.write(data)
            proc.stdin.close()
            while chunk := await proc.stdout.read(65536):
                if len(result) + len(chunk) > MAX + 128:
                    raise ValueError()
                result.extend(chunk)
            await proc.wait()
    finally:
        if proc.returncode is None:
            proc.kill()
            # Drain pending output so pipe backpressure cannot delay process cleanup.
            await proc.communicate()
    if proc.returncode:
        if arguments == ("--repair",):
            refusal_codes = (10, 11, 12, 13, 14, 15)
        elif not arguments:
            refusal_codes = (10, 11, 12, 13)
        else:
            refusal_codes = ()
        if proc.returncode in refusal_codes:
            raise HTTPException(422, headers={"X-Dossier-PDF-Refusal": str(proc.returncode)})
        if proc.returncode == 2:
            raise HTTPException(422)
        raise ValueError()
    mime, content = result.split(b"\n", 1)
    if not 0 < len(content) <= MAX:
        raise ValueError()
    return mime.decode("ascii"), bytes(content)


async def compatible_copy(data):
    mime, pdf = await run_validator(data, "--repair")
    if mime != "application/pdf" or not pdf.startswith(b"%PDF-") or pdf == data:
        raise ValueError()
    await check_antivirus(pdf)
    mime, preview = await run_validator(pdf, "1")
    media, _, pages = mime.partition(";pages=")
    if (
        media != "image/jpeg"
        or not pages.isdecimal() or not 1 <= int(pages) <= 100
        or not preview.startswith(b"\xff\xd8") or len(preview) > (3 << 20)
    ):
        raise ValueError()
    return Response(pdf + preview, media_type="application/octet-stream", headers={
        "Cache-Control": "no-store", "X-PDF-Bytes": str(len(pdf)), "X-Document-Pages": pages,
    })


@app.post("/prepare")
@app.post("/validate")
async def scan(req: Request, page: int = 0):
    prepare = req.url.path == "/prepare"
    if not 0 <= page <= 100 or (page and prepare):
        raise HTTPException(422)
    if slots.locked():
        raise HTTPException(503)
    async with slots:
        data = bytearray()
        async for chunk in req.stream():
            if len(chunk) + len(data) > MAX:
                raise HTTPException(413)
            data.extend(chunk)
        try:
            # One deadline covers both antivirus passes, conversion and first-page rendering.
            async with asyncio.timeout(32):
                await check_signatures()
                await check_antivirus(data)
                if prepare:
                    return await compatible_copy(data)
                mime, content = await run_validator(data, *([str(page)] if page else []))
                return Response(content, media_type=mime, headers={"Cache-Control": "no-store"})
        except (OSError, ValueError, IndexError, asyncio.TimeoutError,
                asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            raise HTTPException(503) from None

"""Standalone stdin/stdout validator. Run only in the unprivileged scanner container."""

import hashlib
import io
import math
import os
import re
import resource
import sys
import warnings
from decimal import Decimal
from urllib.parse import urlsplit

MAX = 5 * 1024 * 1024
OBJECT_BUDGET = 120000
resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
resource.setrlimit(resource.RLIMIT_AS, (512 << 20, 512 << 20))
resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
from PIL import Image, ImageOps
import pikepdf

Image.MAX_IMAGE_PIXELS = 24_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
BLOCKED = {
    "/JS",
    "/JavaScript",
    "/AA",
    "/PA",
    "/EmbeddedFiles",
    "/EF",
    "/XFA",
    "/RichMediaContent",
    "/Launch",
    "/Collection",
    "/RichMediaSettings",
}
ACTIONS = {
    "/JavaScript",
    "/Launch",
    "/SubmitForm",
    "/ImportData",
    "/GoToR",
    "/GoToE",
    "/Rendition",
    "/Movie",
    "/Sound",
    "/URI",
    "/RichMedia",
    "/EmbeddedFile",
    "/FileAttachment",
    "/3D",
}


class PDFRefused(ValueError):
    """Only these public rejection categories leave the validation process."""


def local_open_view(view, pages):
    if isinstance(view, pikepdf.Dictionary):
        if (
            set(view.keys()) - {"/S", "/D", "/Type"}
            or view.get("/S") != pikepdf.Name.GoTo
            or view.get("/Type", pikepdf.Name.Action) != pikepdf.Name.Action
        ):
            return False
        view = view.get("/D")
    if not isinstance(view, pikepdf.Array) or not 2 <= len(view) <= 6:
        return False
    page, mode, *position = view
    if not (
        isinstance(page, pikepdf.Dictionary) and page.objgen in pages
        and isinstance(mode, pikepdf.Name)
    ):
        return False
    mode = str(mode)
    arity = {"/Fit": 0, "/FitB": 0, "/FitH": 1, "/FitBH": 1, "/FitV": 1,
             "/FitBV": 1, "/XYZ": 3, "/FitR": 4}
    return arity.get(mode) == len(position) and all(
        type(n) in (int, Decimal) or (n is None and mode != "/FitR") for n in position
    )


def is_signed_value(value, file_size):
    if not isinstance(value, pikepdf.Dictionary) or value.get("/Type", pikepdf.Name.Sig) not in (
        pikepdf.Name.Sig, pikepdf.Name.DocTimeStamp
    ):
        return False
    ranges = value.get("/ByteRange")
    contents = value.get("/Contents")
    if not (
        isinstance(contents, pikepdf.String) and any(bytes(contents))
        and isinstance(ranges, pikepdf.Array) and len(ranges) == 4
        and all(type(n) is int for n in ranges)
    ):
        return False
    start, length, next_start, next_length = ranges
    return start == 0 and 0 < length < next_start and next_length > 0 and next_start + next_length <= file_size


def signature_widgets(form, file_size):
    # Empty forms are commonly attached by PDF generators. For forms with
    # fields, admit only completed signature fields and their display widgets.
    # Signature authenticity is outside the structural check.
    if not isinstance(form, pikepdf.Dictionary) or set(form.keys()) - {
        "/Fields", "/SigFlags", "/NeedAppearances", "/DA", "/DR", "/Q"
    }:
        raise PDFRefused(11)
    roots = form.get("/Fields", pikepdf.Array())
    if not isinstance(roots, pikepdf.Array):
        raise PDFRefused(12)
    if len(roots) > OBJECT_BUDGET:
        raise ValueError()
    stack = [(field, None, None, False) for field in roots]
    visited, widgets = set(), set()
    while stack:
        field, expected_parent, kind, signed = stack.pop()
        if not isinstance(field, pikepdf.Dictionary) or not field.is_indirect or field.objgen in visited:
            raise PDFRefused(12)
        visited.add(field.objgen)
        parent = field.get("/Parent")
        if parent is not None and not isinstance(parent, pikepdf.Dictionary):
            raise PDFRefused(12)
        if (parent.objgen if parent is not None else None) != expected_parent:
            raise PDFRefused(12)
        kind = field.get("/FT", kind)
        if kind not in (None, pikepdf.Name.Sig) or "/A" in field or "/AA" in field:
            raise PDFRefused(11)
        if "/V" in field:
            if kind != pikepdf.Name.Sig or not is_signed_value(field.V, file_size):
                raise PDFRefused(11)
            signed = True
        children = field.get("/Kids")
        if children is not None:
            if not isinstance(children, pikepdf.Array) or not len(children) or "/Subtype" in field:
                raise PDFRefused(11)
            if len(visited) + len(stack) + len(children) > OBJECT_BUDGET:
                raise ValueError()
            stack.extend((child, field.objgen, kind, signed) for child in children)
        else:
            if kind != pikepdf.Name.Sig or not signed:
                raise PDFRefused(11)
            if "/Subtype" in field:
                if field.Subtype != pikepdf.Name.Widget:
                    raise PDFRefused(11)
                widgets.add(field.objgen)
    return widgets


def absolute_https(value):
    if not isinstance(value, pikepdf.String):
        return False
    raw = bytes(value)
    if b"\\" in raw or any(c <= 32 or c >= 127 for c in raw):
        return False
    try:
        url = urlsplit(raw.decode("ascii"))
        host = url.hostname
        if not host or url.scheme != "https":
            return False
        if ":" not in host:
            domain = host.removesuffix(".")
            label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
            if len(domain) > 253 or not all(re.fullmatch(label, part) for part in domain.split(".")):
                return False
        # Restrict the authority to a hostname (or bracketed IPv6) and optional port.
        # In particular, do not interpret credentials or encoded delimiters as a host.
        return (
            re.fullmatch(r"(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:.]+\])(?::[0-9]+)?", url.netloc) is not None
            and (url.port is None or url.port > 0)
        )
    except ValueError:
        return False


def page_https_links(pdf):
    annotations, indirect_actions = set(), set()
    budget = OBJECT_BUDGET
    for page in pdf.pages:
        entries = page.obj.get("/Annots")
        if not isinstance(entries, pikepdf.Array):
            continue
        budget -= len(entries)
        if budget < 0:
            raise ValueError()
        for link in entries:
            if not isinstance(link, pikepdf.Dictionary) or link.get("/Subtype") != pikepdf.Name.Link:
                continue
            action = link.get("/A")
            if not isinstance(action, pikepdf.Dictionary) or action.get("/S") != pikepdf.Name.URI:
                continue
            if (
                not link.is_indirect or link.get("/Type", pikepdf.Name.Annot) != pikepdf.Name.Annot
                or "/Dest" in link or "/PA" in link or "/AA" in link
                or ("/P" in link and (not isinstance(link.P, pikepdf.Dictionary) or link.P.objgen != page.obj.objgen))
                or set(action.keys()) - {"/S", "/Type", "/URI", "/IsMap"}
                or action.get("/Type", pikepdf.Name.Action) != pikepdf.Name.Action
                or action.get("/IsMap", False) is not False or not absolute_https(action.get("/URI"))
            ):
                raise PDFRefused(11)
            annotations.add(link.objgen)
            if action.is_indirect:
                indirect_actions.add(action.objgen)
    return annotations, indirect_actions


def check_objects(pdf, file_size, *, require_unsigned=False):
    pages = {page.obj.objgen for page in pdf.pages}
    form = pdf.Root.get("/AcroForm")
    widgets = signature_widgets(form, file_size) if form is not None else set()
    annotations, actions = page_https_links(pdf)
    # None means an entry in the PDF object table rather than an incoming reference.
    stack = [(pdf.trailer, False)] if require_unsigned else [(obj, None) for obj in pdf.objects]
    seen = set()
    budget = OBJECT_BUDGET
    while stack:
        obj, link_reference = stack.pop()
        budget -= 1
        if budget < 0:
            raise ValueError()
        dictionary = isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream))
        uri_action = dictionary and obj.get("/S") == pikepdf.Name.URI
        # Check every incoming edge, including a second reference to an action
        # already seen as the primary action of a valid page link.
        if uri_action and not (link_reference or (link_reference is None and obj.objgen in actions)):
            raise PDFRefused(11)
        if isinstance(obj, pikepdf.Object) and obj.is_indirect:
            if obj.objgen in seen:
                continue
            seen.add(obj.objgen)
        if dictionary:
            keys = obj.keys()
            if require_unsigned and (
                {"/ByteRange", "/Perms", "/DSS", "/DocMDP", "/FieldMDP", "/SigFlags"}.intersection(keys)
                or obj.get("/Type") in (pikepdf.Name.Sig, pikepdf.Name.DocTimeStamp, pikepdf.Name.SigRef)
                or obj.get("/FT") == pikepdf.Name.Sig
            ):
                raise PDFRefused(15)
            if BLOCKED.intersection(keys) or ("/AcroForm" in keys and obj.objgen != pdf.Root.objgen):
                raise PDFRefused(11)
            if "/OpenAction" in keys and (obj.objgen != pdf.Root.objgen or not local_open_view(obj.OpenAction, pages)):
                raise PDFRefused(11)
            if form is not None and obj.get("/Subtype") == pikepdf.Name.Widget and obj.objgen not in widgets:
                raise PDFRefused(11)
            if "/URI" in keys and not uri_action:
                # The optional catalogue URI dictionary supplies a default base.
                # Every admitted link still has to carry an absolute HTTPS URI.
                uri = obj.URI
                if not (obj.objgen == pdf.Root.objgen and isinstance(uri, pikepdf.Dictionary)
                        and set(uri.keys()) <= {"/Base"} and ("/Base" not in uri or absolute_https(uri.Base))):
                    raise PDFRefused(11)
            action_keys = ("/Type", "/Subtype") if uri_action else ("/S", "/Type", "/Subtype")
            if any(str(obj.get(key, "")) in ACTIONS for key in action_keys):
                raise PDFRefused(11)
            stack.extend((v, key == "/A" and obj.objgen in annotations) for key, v in obj.items())
        elif isinstance(obj, pikepdf.Array):
            stack.extend((v, False) for v in obj)
    if require_unsigned:
        # QPDF drops unreferenced objects when saving. Refuse even a benign
        # detached dictionary/stream that the recipient would otherwise lose.
        for obj in pdf.objects:
            if isinstance(obj, pikepdf.Object) and obj.is_indirect and obj.objgen not in seen:
                raise PDFRefused(14)


def validate(data):
    if not 0 < len(data) <= MAX:
        raise ValueError()
    if data.startswith(b"%PDF-"):
        if not data.rstrip().endswith(b"%%EOF"):
            raise PDFRefused(12)
        try:
            with pikepdf.open(io.BytesIO(data), attempt_recovery=False) as pdf:
                if pdf.is_encrypted:
                    raise PDFRefused(10)
                if len(pdf.pages) > 100:
                    raise PDFRefused(13)
                if not len(pdf.pages) or pdf.check_pdf_syntax():
                    raise PDFRefused(12)
                check_objects(pdf, len(data))
        except pikepdf.PasswordError:
            raise PDFRefused(10) from None
        except pikepdf.PdfError:
            raise PDFRefused(12) from None
        return b"application/pdf", data
    with Image.open(io.BytesIO(data), formats=["JPEG", "PNG"]) as im:
        fmt = im.format
        if (
            getattr(im, "n_frames", 1) != 1
            or im.width * im.height > Image.MAX_IMAGE_PIXELS
        ):
            raise ValueError()
        im.load()
        image = ImageOps.exif_transpose(im).convert("RGB" if fmt == "JPEG" else "RGBA")
        image.info.clear()
        out = io.BytesIO()
        image.save(out, fmt)
        result = out.getvalue()
        if len(result) > MAX:
            raise ValueError()
        return (b"image/jpeg" if fmt == "JPEG" else b"image/png"), result


# Repair is opt-in. Admit only a single revision with ordinary, individually
# identifiable objects. Never let the reconstructed index choose between two
# definitions or discard an unexamined object from the input.
OBJECT_HEADER = re.compile(rb"(?<!\S)([0-9]{1,10})[\x00\t\n\f\r ]+([0-9]{1,5})[\x00\t\n\f\r ]+obj\b")
INDEX_WARNING = re.compile(
    r"(?:file is damaged|can't find startxref|xref not found|"
    r"Attempting to reconstruct cross-reference table|expected (?:[0-9]+ [0-9]+|n n) obj|"
    r"reported number of objects \([0-9]+\) is not one plus the highest object number \([0-9]+\)|"
    r"stream keyword followed by carriage return only)"
)


def confirm_recovery(pdf, data):
    if (data.count(b"%%EOF") != 1 or data.count(b"startxref") != 1
            or "/Prev" in pdf.trailer or "/XRefStm" in pdf.trailer):
        raise PDFRefused(14)

    # QPDF's diagnostic prefix can include object numbers and file positions.
    # Limit the *entire* final diagnostic to known index/line-ending issues.
    problems = pdf.check_pdf_syntax()
    if any(not msg.startswith("WARNING: ") or not INDEX_WARNING.fullmatch(msg.rsplit(": ", 1)[-1])
           for msg in problems):
        raise PDFRefused(14)
    table = pdf.get_xref_table()
    if len(table) > OBJECT_BUDGET:
        raise PDFRefused(14)
    seen = set()
    for definition in OBJECT_HEADER.finditer(data):
        key = tuple(map(int, definition.groups()))
        entry = table.get(key)
        if key in seen or entry is None or entry.type != 1 or entry.offset != definition.start():
            raise PDFRefused(14)
        seen.add(key)
    if seen != table.keys():
        raise PDFRefused(14)
    check_objects(pdf, len(data), require_unsigned=True)


def same_contents(source, copy):
    # Object numbers and trailer bookkeeping may change. Compare the entire
    # reachable graph, including metadata, annotation targets and stream bytes.
    bookkeeping = {"/Size", "/ID"}
    keys = set(source.trailer.keys()) - bookkeeping
    if keys != set(copy.trailer.keys()) - bookkeeping:
        return False
    stack = [(source.trailer[key], copy.trailer[key]) for key in keys]
    paired = {}
    remaining = OBJECT_BUDGET
    while stack:
        left, right = stack.pop()
        remaining -= 1
        if remaining < 0:
            return False
        if isinstance(left, pikepdf.Object) and left.is_indirect:
            if not isinstance(right, pikepdf.Object) or not right.is_indirect:
                return False
            if left.objgen in paired:
                if paired[left.objgen] != right.objgen:
                    return False
                continue
            paired[left.objgen] = right.objgen
        if isinstance(left, (pikepdf.Stream, pikepdf.Dictionary)):
            stream = isinstance(left, pikepdf.Stream)
            if not isinstance(right, pikepdf.Stream if stream else pikepdf.Dictionary):
                return False
            left_keys, right_keys = set(left.keys()), set(right.keys())
            if stream:
                raw = left.read_raw_bytes()
                if raw != right.read_raw_bytes():
                    return False
                # QPDF omits the Flate filter for an empty content stream.
                if (not raw and left.get("/Filter") == pikepdf.Name.FlateDecode
                        and "/Filter" not in right and "/DecodeParms" not in left):
                    left_keys.remove("/Filter")
            if left_keys != right_keys:
                return False
            stack.extend((left[k], right[k]) for k in left_keys)
        elif isinstance(left, pikepdf.Array):
            if not isinstance(right, pikepdf.Array) or len(left) != len(right):
                return False
            stack.extend(zip(left, right))
        elif type(left) is not type(right) or left != right:
            return False
    return True


def page_renders(data):
    import pypdfium2 as pdfium

    result = []
    with pdfium.PdfDocument(data) as document:
        if not 1 <= len(document) <= 100:
            raise PDFRefused(14)
        for index in range(len(document)):
            page = document[index]
            try:
                w, h = page.get_size()
                if not all(math.isfinite(n) and n > 0 for n in (w, h)):
                    raise PDFRefused(14)
                bitmap = page.render(scale=min(2, 1400 / max(w, h)), draw_annots=True)
                try:
                    result.append((w, h, page.get_rotation(), bitmap.width, bitmap.height,
                                   hashlib.sha256(bitmap.buffer).digest()))
                finally:
                    bitmap.close()
            finally:
                page.close()
    return result


def repair(data):
    if not 0 < len(data) <= MAX or not data.startswith(b"%PDF-") or not data.rstrip().endswith(b"%%EOF"):
        raise PDFRefused(14)
    if any(marker in data for marker in (b"/ByteRange", b"/DocTimeStamp", b"/DocMDP", b"/SigFlags")):
        raise PDFRefused(15)
    try:
        # Only a structural rejection can enter this path; the initial strict
        # validation cannot be replaced by a user-controlled request flag.
        validate(data)
    except PDFRefused as refusal:
        if refusal.args != (12,):
            raise
    else:
        raise PDFRefused(14)

    try:
        with pikepdf.open(io.BytesIO(data), attempt_recovery=True) as doc:
            if doc.is_encrypted:
                raise PDFRefused(10)
            if len(doc.pages) > 100:
                raise PDFRefused(13)
            if not len(doc.pages):
                raise PDFRefused(14)
            confirm_recovery(doc, data)
            dst = io.BytesIO()
            doc.save(dst, fix_metadata_version=False, compress_streams=False,
                     stream_decode_level=pikepdf.StreamDecodeLevel.none)
            repaired = dst.getvalue()
            if not 0 < len(repaired) <= MAX:
                raise PDFRefused(14)
            mime, result = validate(repaired)
            with pikepdf.open(io.BytesIO(result), attempt_recovery=False) as copy:
                if not same_contents(doc, copy) or doc.get_warnings() or copy.get_warnings():
                    raise PDFRefused(14)
    except pikepdf.PasswordError:
        raise PDFRefused(10) from None
    except pikepdf.PdfError:
        raise PDFRefused(14) from None
    if page_renders(data) != page_renders(result):
        raise PDFRefused(14)
    return mime, result


if __name__ == "__main__":
    try:
        data = sys.stdin.buffer.read(MAX + 1)
        if sys.argv[1:] == ["--repair"]:
            mime, content = repair(data)
        elif len(sys.argv) == 2:
            import pypdfium2 as pdfium

            doc = pdfium.PdfDocument(data)
            index = int(sys.argv[1]) - 1
            if not 0 <= index < len(doc) <= 100:
                raise ValueError()
            page = doc[index]
            w, h = page.get_size()
            if min(w, h) <= 0:
                raise ValueError()
            bitmap = page.render(scale=min(2, 1400 / max(w, h)))
            out = io.BytesIO()
            bitmap.to_pil().convert("RGB").save(out, "JPEG", quality=85)
            mime, content = (
                ("image/jpeg;pages=" + str(len(doc))).encode(),
                out.getvalue(),
            )
        else:
            mime, content = validate(data)
        sys.stdout.buffer.write(mime + b"\n" + content)
    except PDFRefused as refused:
        os._exit(refused.args[0])
    except Exception:
        os._exit(14 if sys.argv[1:] == ["--repair"] else 2)

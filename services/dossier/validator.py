"""Standalone stdin/stdout validator. Run only in the unprivileged scanner container."""

import io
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


def check_objects(pdf, file_size):
    pages = {page.obj.objgen for page in pdf.pages}
    form = pdf.Root.get("/AcroForm")
    widgets = signature_widgets(form, file_size) if form is not None else set()
    annotations, actions = page_https_links(pdf)
    # None means an entry in the PDF object table rather than an incoming reference.
    stack = [(obj, None) for obj in pdf.objects]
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


if __name__ == "__main__":
    try:
        data = sys.stdin.buffer.read(MAX + 1)
        if len(sys.argv) == 2:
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
        os._exit(2)

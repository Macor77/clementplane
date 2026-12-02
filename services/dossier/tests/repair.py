"""Opt-in PDF copy validation using locally generated, fictitious documents."""

import io
import re
import subprocess
import sys
import unittest
from pathlib import Path

import pikepdf
from PIL import Image

VALIDATOR = Path(__file__).resolve().parents[1] / "validator.py"


def document(edit=None, pages=1, **options):
    output = io.BytesIO()
    with pikepdf.Pdf.new() as pdf:
        for _ in range(pages):
            pdf.add_blank_page()
        if edit is not None:
            edit(pdf)
        pdf.save(output, **options)
    return output.getvalue()


def misplaced_index(data):
    return re.sub(rb"(startxref\s+)[0-9]+", rb"\g<1>0", data, count=1)


class CompatibleCopyTest(unittest.TestCase):
    def validate(self, data, *args, expected):
        result = subprocess.run(
            [sys.executable, "-I", VALIDATOR, *args], input=data, capture_output=True,
            timeout=12,
        )
        self.assertEqual(result.returncode, expected)
        if expected:
            self.assertEqual(result.stdout, b"")
            return
        mime, content = result.stdout.split(b"\n", 1)
        self.assertEqual(mime, b"application/pdf")
        return content

    def compatible_copy(self, original):
        damaged = misplaced_index(original)
        self.validate(damaged, expected=12)
        copy = self.validate(damaged, "--repair", expected=0)
        self.assertNotEqual(copy, damaged)
        self.assertEqual(self.validate(copy, expected=0), copy)
        return copy

    def test_scanned_pages_preserve_images(self):
        image = Image.new("RGB", (240, 160), "white")
        image.paste("blue", (20, 10, 200, 120))
        other = Image.new("RGB", (160, 240), "green")
        output = io.BytesIO()
        image.save(output, "PDF", save_all=True, append_images=[other])
        original = output.getvalue()
        copy = self.compatible_copy(original)
        with pikepdf.open(io.BytesIO(original)) as before, pikepdf.open(io.BytesIO(copy)) as after:
            self.assertEqual(len(before.pages), len(after.pages))
            for a, b in zip(before.pages, after.pages):
                self.assertEqual(list(a.MediaBox), list(b.MediaBox))
                image_a, = a.get_images().values()
                image_b, = b.get_images().values()
                self.assertEqual(image_a.read_raw_bytes(), image_b.read_raw_bytes())

    def test_link_destination_and_metadata(self):
        address = "https://example.org/certificat"

        def add_link(pdf):
            pdf.docinfo.Title = "Document exemple"
            action = pikepdf.Dictionary(S=pikepdf.Name.URI, URI=address)
            annotation = pikepdf.Dictionary(
                Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Link, A=action, Rect=[0, 0, 50, 20]
            )
            pdf.pages[0].Annots = [pdf.make_indirect(annotation)]

        copy = self.compatible_copy(document(add_link, pages=2))
        with pikepdf.open(io.BytesIO(copy)) as pdf:
            self.assertEqual(str(pdf.pages[0].Annots[0].A.URI), address)
            self.assertEqual(str(pdf.docinfo.Title), "Document exemple")

    def test_signature_field(self):
        def signature_field(pdf):
            # Structural fixture for a signed document; carries no signing identity.
            value = pikepdf.Dictionary(Type=pikepdf.Name.Sig, Contents=pikepdf.String(b"fixture"),
                                       ByteRange=[0, 100, 120, 10])
            field = pdf.make_indirect(pikepdf.Dictionary(FT=pikepdf.Name.Sig, V=value))
            pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[field], SigFlags=3)

        original = document(signature_field)
        self.assertEqual(self.validate(original, expected=0), original)
        self.validate(original, "--repair", expected=15)
        self.validate(misplaced_index(original), "--repair", expected=15)

    def test_editable_form(self):
        def editable_form(pdf):
            field = pdf.make_indirect(pikepdf.Dictionary(FT=pikepdf.Name.Tx, T="Nom"))
            pdf.Root.AcroForm = pikepdf.Dictionary(Fields=[field])

        self.validate(misplaced_index(document(editable_form)), "--repair", expected=11)

    def test_repair_eligibility(self):
        self.validate(document(), "--repair", expected=14)
        self.validate(document()[:-8], "--repair", expected=14)
        self.validate(b"", "--repair", expected=14)
        self.validate(misplaced_index(document(pages=101)), "--repair", expected=13)
        encrypted = document(encryption=pikepdf.Encryption(owner="fictif", user="fictif", R=6))
        self.validate(misplaced_index(encrypted), "--repair", expected=10)


if __name__ == "__main__":
    unittest.main()

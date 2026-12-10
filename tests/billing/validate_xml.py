"""Optional independent validation of a synthetic invoice and credit with pinned CEN/OASIS artefacts."""
import os
from pathlib import Path
from lxml import etree
from saxonche import PySaxonProcessor

def validate(documents):
    root=Path(os.environ["BILLING_TEST_UBL_VALIDATORS"])
    processor=PySaxonProcessor(license=False)
    stylesheet=processor.new_xslt30_processor().compile_stylesheet(stylesheet_file=str(root/"EN16931.xslt"))
    for name,xml in documents:
        doc=etree.fromstring(xml.encode())
        kind=etree.QName(doc).localname
        schema=etree.XMLSchema(etree.parse(str(root/f"xsd/maindoc/UBL-{kind}-2.1.xsd")))
        schema.assertValid(doc)
        report=stylesheet.transform_to_string(xdm_node=processor.parse_xml(xml_text=xml))
        failures=etree.fromstring(report.encode()).xpath('//*[local-name()="failed-assert" and not(@flag="warning")]')
        if failures:
            raise AssertionError((name,[(item.get("id"),"".join(item.itertext()).strip()) for item in failures]))

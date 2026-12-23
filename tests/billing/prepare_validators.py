"""Download public validation tools only. Receives no invoice, key or DSN."""
from email.utils import parsedate_to_datetime
import hashlib
from pathlib import Path
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request
from zipfile import ZipFile

ASSETS={
    "oasis.zip":("https://docs.oasis-open.org/ubl/os-UBL-2.1/UBL-2.1.zip",
                 "60b80d76394a8a2add90723ecb8e0e2e9d826775de9749df37a72d60703f86ed"),
    "cen.zip":("https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/download/validation-1.3.17/en16931-ubl-1.3.17.zip",
               "bf02a0e3f6cbe692a4a28e70be7bdcaded5612b4169b543e13d6cb4f33c29e92"),
    "BR-FR.xslt":("https://raw.githubusercontent.com/fnfempe/France_RFE/97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d/FNFE_RFE_INVOICE/UBL/EN16931/2xslt/BR-FR-Flux2-Schematron-UBL.xslt",
                  "5ab722085cf69301acdecbb70b38620524488c602316bfba34b00fb78deb8631"),
    "saxon.jar":("https://repo.maven.apache.org/maven2/net/sf/saxon/Saxon-HE/10.9/Saxon-HE-10.9.jar",
                 "491d8edf4ec811d15c2b2417b007218b9b938f15e4dfbad004025beb4e70e960"),
}


# Only this pinned public build dependency has an alternate repository.
# Never retry an integrity failure. No customer data is available at build time.
SAXON_MIRROR="https://maven-central.storage-download.googleapis.com/maven2/net/sf/saxon/Saxon-HE/10.9/Saxon-HE-10.9.jar"


def download(name,url,dest):
    """Retry temporary public host failures without ever accepting a different asset."""
    print("Outil de validation",name,flush=True)
    for delay in (5,15,45,None):
        try:
            with urllib.request.urlopen(url,timeout=60) as response,dest.open("wb") as file:
                shutil.copyfileobj(response,file)
            return
        except urllib.error.HTTPError as error:
            error.close()
            if error.code==429 and name=="saxon.jar" and url==ASSETS[name][0]:
                print("Maven Central indisponible · miroir du même fichier",flush=True)
                return download(name,SAXON_MIRROR,dest)
            if delay is None or error.code not in (429,500,502,503,504):
                raise
            after=error.headers.get("Retry-After")
            if after:
                try:
                    wait=int(after) if after.isdecimal() else parsedate_to_datetime(after).timestamp()-time.time()
                except (TypeError,ValueError,OverflowError):
                    wait=0
                if wait>90:
                    raise
                delay=max(delay,wait)
        except (urllib.error.URLError,TimeoutError):
            if delay is None:
                raise
        print("Téléchargement interrompu",name,"· reprise dans",round(delay),"s",flush=True)
        time.sleep(delay)


def prepare(target):
    target.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for name,(url,digest) in ASSETS.items():
            dest=Path(tmp)/name
            download(name,url,dest)
            if hashlib.sha256(dest.read_bytes()).hexdigest()!=digest:
                raise ValueError("Empreinte invalide pour "+name)
            if name=="cen.zip":
                with ZipFile(dest) as bundle:
                    (target/"EN16931.xslt").write_bytes(bundle.read("xslt/EN16931-UBL-validation.xslt"))
            elif name=="oasis.zip":
                with ZipFile(dest) as bundle:
                    bundle.extractall(target,[p for p in bundle.namelist() if p.startswith("xsd/")])
            else:
                shutil.copyfile(dest,target/name)

if __name__=="__main__":
    prepare(Path(sys.argv[1]))

"""Portable offline store for fictional acceptance data. Key supplied separately by the operator."""
import base64
import calendar
from contextlib import contextmanager
from datetime import date
import hashlib
import json
import os
import re
import sqlite3
import unicodedata
from uuid import UUID

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()


def accounting_expiry(close):
    year=close.year+10
    return date(year,close.month,min(close.day,calendar.monthrange(year,close.month)[1]))


def manual_inventory(bundle,entity,issued,dispatches):
    """Read the exact reserved XML and the trainer's own declaration, if any."""
    rows=bundle.get("manual_handoffs")
    if not isinstance(rows,list):
        raise ValueError("Dépôts manuels manquants")
    index={}
    for m in rows:
        doc=m.get("document_id")
        if (doc not in issued or doc in dispatches or doc in index or m.get("entity_id")!=str(entity)
                or not {"phase","day","reference","sha256","xml_base64"}.issubset(m)):
            raise ValueError("Circuit de transmission ou entreprise incohérents")
        phase,day,ref=m["phase"],m["day"],m["reference"]
        if phase=="reserved":
            if day is not None or ref is not None:
                raise ValueError("Réservation avec dépôt")
        elif (phase!="declared" or not isinstance(day,str) or date.fromisoformat(day).isoformat()!=day
              or not issued[doc].get("issued_on") or day<issued[doc]["issued_on"]
              or not isinstance(ref,str) or not ref.strip() or len(ref)>80
              or any(unicodedata.category(c)=="Cc" for c in ref)):
            raise ValueError("Date ou référence du dépôt incorrecte")
        if not isinstance(m["xml_base64"],str):
            raise ValueError("XML réservé manquant")
        encoded="".join(m["xml_base64"].split())
        raw=base64.b64decode(encoded,validate=True)
        if not raw or base64.b64encode(raw).decode()!=encoded or hashlib.sha256(raw).hexdigest()!=m["sha256"]:
            raise ValueError("Empreinte du fichier réservé invalide")
        index[doc]=[m["sha256"],phase,day,ref]
    return index


def _series_date(day):
    if isinstance(day,str) and len(day)==10:
        try:
            if date.fromisoformat(day).isoformat()==day:
                return day
        except ValueError:
            pass
    raise ValueError("Date de numérotation invalide")


def verify_series(bundle,issued):
    """Rebuild the sequence from its original cutover, irrespective of export order."""
    starts=[row.get("details") for row in bundle["access_history"] if row.get("change")=="series.INSERT"]
    if len(starts)!=1 or not isinstance(starts[0],dict):
        raise ValueError("Origine de la série absente ou en double")
    start,series=starts[0],bundle["series"]
    prefix,width=series.get("prefix"),series.get("min_digits",1)
    first,last=start.get("last_value"),series.get("last_value")
    # Older inventories omitted the width in both the audit and the counter.
    if (not isinstance(prefix,str) or not re.fullmatch(r"[A-Za-z0-9/-]{1,24}",prefix)
            or start.get("prefix")!=prefix or ("min_digits" in start)!=("min_digits" in series)
            or type(width) is not int or not 1<=width<=15
            or type(start.get("min_digits",1)) is not int or start.get("min_digits",1)!=width
            or type(first) is not int or type(last) is not int or not 0<=first<=last<=999999999999999
            or last-first!=len(issued) or "date" not in start or "last_issue_date" not in series):
        raise ValueError("Compteur ou format de série incohérent")
    previous=start["date"]
    if first:
        _series_date(previous)
    elif previous is not None:
        raise ValueError("Date inattendue en début de série")
    by_number={}
    for snapshot in issued.values():
        number=snapshot.get("number")
        if not isinstance(number,str) or number in by_number:
            raise ValueError("Numéro de pièce absent ou en double")
        by_number[number]=_series_date(snapshot.get("issued_on"))
    # Bound the work by actual documents, never by a supplied counter.
    for offset in range(1,len(issued)+1):
        day=by_number.get(prefix+str(first+offset).zfill(width))
        if day is None or (previous is not None and day<previous):
            raise ValueError("Rupture de numérotation ou de chronologie")
        previous=day
    if series["last_issue_date"]!=previous:
        raise ValueError("Dernière date de la série incohérente")


def pdf_inventory(bundle,entity,issued,sources):
    """Validate server copies against the corresponding frozen JSON, one PDF at a time."""
    pending={doc for doc,snapshot in issued.items() if "pdf_archive" in snapshot}
    rows=bundle.get("pdf_copies")
    if not pending or not isinstance(rows,list) or len(rows)!=len(pending):
        raise ValueError("Nombre de PDF incohérent")
    index={}
    limit=8*1024*1024
    for row in rows:
        if not isinstance(row,dict):
            raise ValueError("Archive PDF invalide")
        doc=row.get("document_id")
        if (row.get("entity_id")!=str(entity) or not isinstance(doc,str) or doc not in pending
                or row.get("source_sha256")!=sources[doc] or not isinstance(row.get("base64"),str)):
            raise ValueError("PDF sans pièce correspondante ou en double")
        pending.remove(doc)
        encoded=re.sub(r"[\r\n\t ]","",row["base64"])
        if len(encoded)>4*((limit+2)//3):
            raise ValueError("Archive PDF trop volumineuse")
        raw=base64.b64decode(encoded,validate=True)
        if (len(raw)>limit or not raw.startswith(b"%PDF-") or not raw.rstrip(b" \r\n\t").endswith(b"%%EOF")
                or base64.b64encode(raw).decode()!=encoded or hashlib.sha256(raw).hexdigest()!=row.get("sha256")):
            raise ValueError("Archive PDF incomplète ou empreinte invalide")
        index[doc]=[sources[doc],row["sha256"]]
    return index


def verify_inventory(bundle,entity,issued):
    """Cross-check a new export before sealing it. Earlier v1 copies had no inventory."""
    version=bundle.get("recovery_index_version")
    if "manual_handoffs" in bundle and version not in (2,3):
        raise ValueError("Inventaire des dépôts manquant")
    if version!=3 and ("pdf_copies" in bundle or any("pdf_archive" in s for s in issued.values())):
        raise ValueError("Inventaire des PDF manquant")
    if "recovery_index_version" not in bundle and "recovery_index" not in bundle:
        return {}
    if type(version) is not int or version not in (1,2,3) or bundle.get("event_index_version")!=1:
        raise ValueError("Format de l’inventaire invalide")
    if not isinstance(bundle.get("series"),dict) or bundle["series"].get("entity_id")!=str(entity):
        raise ValueError("Série hors périmètre")
    required=("documents","archives","dispatches","transmission_events","events","evidence","actions",
              "report_status","report_drafts","sandbox_attempts","sandbox_links","bank_history","access_history",
              "customers","missions","applied_deposits","exports")
    if any(not isinstance(bundle.get(k),list) for k in required):
        raise ValueError("Collection absente dans la copie")
    verify_series(bundle,issued)
    for doc in bundle["documents"]:
        if doc["status"]!="issued":
            if doc.get("number") is not None or doc.get("snapshot") is not None:
                raise ValueError("Brouillon numéroté ou figé")
            continue
        snapshot=issued[doc["id"]]
        if (snapshot.get("number")!=doc.get("number") or snapshot.get("kind")!=doc.get("kind")
                or snapshot.get("seller",{}).get("siren")!=bundle["entity"].get("siren")):
            raise ValueError("Identité de la pièce incohérente")
        original=doc.get("original_id")
        if (bool(original)!=bool(snapshot.get("original_number")) or
                (original and (original not in issued or original==doc["id"] or
                               issued[original]["number"]!=snapshot.get("original_number")))):
            raise ValueError("Pièce d’origine incohérente")
    payments={}
    for action in bundle["actions"]:
        if action["kind"] not in ("payment","reverse"):
            continue
        data=action["data"]
        if action["document_id"] not in issued or action["id"] in payments:
            raise ValueError("Règlement sans pièce ou en double")
        payments[action["id"]]=[action["document_id"],action["kind"],data["amount"],
                                data.get("payment_id"),data.get("date")]
    reversed_ids=set()
    for doc,kind,amount,original,_ in payments.values():
        if kind=="reverse":
            if original in reversed_ids or payments.get(original,[])[:3]!=[doc,"payment",amount]:
                raise ValueError("Annulation sans règlement concordant")
            reversed_ids.add(original)
    expected={
        "entity_id":str(entity),
        "counts":{k:len(v) for k,v in bundle.items() if isinstance(v,list)},
        "archives":{a["document_id"]:a["sha256"] for a in bundle["archives"]},
        "dispatches":{d["document"]:[d["plan"]["channel"],d["sha256"]] for d in bundle["dispatches"]},
        "evidence":{e["id"]:[e["document_id"],e["sha256"]] for e in bundle["evidence"]},
        "payments":payments,
    }
    if version>=2:
        expected["manual_handoffs"]=manual_inventory(bundle,entity,issued,expected["dispatches"])
    if version==3:
        expected["pdf_copies"]=pdf_inventory(bundle,entity,issued,expected["archives"])
    if canonical(expected)!=canonical(bundle.get("recovery_index")):
        raise ValueError("Inventaire de la copie incohérent")
    return expected.get("pdf_copies",{})


def verify_export(bundle,entity):
    """Validate the structure against the issuer and the actual frozen source bytes."""
    if bundle.get("format")!="clementplane-billing-fixture-v1" or str(bundle["entity"]["id"])!=str(entity):
        raise ValueError("Émetteur ou format inattendu")
    for section in ("documents","customers","actions","events","access_history","missions",
                    "applied_deposits","sandbox_attempts","transmission_events","exports",
                    "sandbox_links","report_drafts"):
        if any(str(row.get("entity_id"))!=str(entity) for row in bundle.get(section,[])):
            raise ValueError("Émetteur incohérent dans la copie")
    issued={}
    seen=set()
    for doc in bundle["documents"]:
        key=doc["id"]
        if not key or key in seen or doc["status"] not in ("issued","draft"):
            raise ValueError("Pièce invalide ou en double")
        seen.add(key)
        if doc["status"]=="issued":
            if doc["snapshot"].get("simulation") is not True:
                raise ValueError("Pièce de simulation requise")
            if "pdf_archive" in doc["snapshot"]:
                marker=doc["snapshot"]["pdf_archive"]
                if type(marker) is not int or marker!=1:
                    raise ValueError("Format d’archive PDF inconnu")
            issued[key]=doc["snapshot"]
    hashes={}
    dispatched={}
    for section,data_key,id_key in (("archives","base64","document_id"),("evidence","base64","id"),("dispatches","xml_base64","document")):
        for record in bundle.get(section,[]):
            doc=record["document" if section=="dispatches" else "document_id"]
            if doc not in issued:
                raise ValueError("Pièce liée inconnue")
            if section=="dispatches":
                if doc in dispatched:
                    raise ValueError("Transmission en double")
                dispatched[doc]=record
                if record["plan"]["channel"]=="email" and record["sha256"] is None and record[data_key] is None:
                    continue
                if record["plan"]["channel"]!="platform" or not record.get(data_key):
                    raise ValueError("Original XML manquant ou circuit incohérent")
            raw=base64.b64decode("".join(record[data_key].split()),validate=True)
            actual=hashlib.sha256(raw).hexdigest()
            if actual!=record["sha256"]:
                raise ValueError("Empreinte invalide")
            key=(section,str(record[id_key]),record.get("format"))
            if key in hashes:
                raise ValueError("Entrée en double")
            if section=="archives":
                snapshot=json.loads(raw)
                # Python compares True to 1 as equal. The archived marker must be an integer too.
                if (record["format"]!="snapshot-json-v1" or snapshot!=issued[doc]
                        or ("pdf_archive" in snapshot and type(snapshot["pdf_archive"]) is not int)):
                    raise ValueError("Écart avec la pièce figée")
            hashes[key]=actual
    if set(issued)!={k[1] for k in hashes if k[0]=="archives"}:
        raise ValueError("Archive manquante ou inattendue")
    for section in ("sandbox_attempts","transmission_events","sandbox_links"):
        if any(row["document_id"] not in dispatched for row in bundle.get(section,[])):
            raise ValueError("Transmission sans pièce")
    attempts={a["document_id"]:a for a in bundle.get("sandbox_attempts",[])}
    if len(attempts)!=len(bundle.get("sandbox_attempts",[])):
        raise ValueError("Tentative de dépôt en double")
    references=set()
    company=None
    for doc,attempt in attempts.items():
        number=attempt.get("company_id")
        if (dispatched[doc]["plan"]["channel"]!="platform" or type(number) is not int or number<=0
                or (company is not None and number!=company)):
            raise ValueError("Société de dépôt incohérente")
        company=number
        ref=UUID(str(attempt.get("external_id")))
        if ref in references:
            raise ValueError("Référence de dépôt en double")
        references.add(ref)
    linked=set()
    remote=set()
    refused=set()
    for entry in bundle.get("sandbox_links",[]):
        doc=entry["document_id"]
        key=(entry["company_id"],entry["provider_document_id"])
        outcome=entry.get("outcome","submitted")
        if doc in linked or doc not in attempts or type(key[0]) is not int or attempts[doc]["company_id"]!=key[0]:
            raise ValueError("Rattachement du dépôt incohérent")
        linked.add(doc)
        if outcome=="rejected" and key[1] is None:
            refused.add(doc)
        elif outcome=="submitted" and type(key[1]) is int and key[1]>0 and key not in remote:
            remote.add(key)
        else:
            raise ValueError("Accusé de dépôt incohérent")
    # Event IDs are unique per provider and entity, independent of list order.
    events={doc:{} for doc in dispatched}
    seen_events=set()
    for event in bundle.get("transmission_events",[]):
        doc=event["document_id"]
        provider=event.get("provider")
        expected="superpdp-sandbox" if dispatched[doc]["plan"]["channel"]=="platform" else "brevo-fixture"
        if provider!=expected:
            raise ValueError("Circuit de transmission incohérent")
        if provider=="superpdp-sandbox" and (doc in refused or doc not in attempts or
                ("sandbox_links" in bundle and doc not in linked)):
            raise ValueError("Événement sans dépôt confirmé")
        identifier,code=event.get("event_id"),event.get("code")
        if (not isinstance(identifier,str) or not 1<=len(identifier)<=160 or
                not isinstance(code,str) or not 1<=len(code)<=120 or not code.strip() or
                (provider,identifier) in seen_events):
            raise ValueError("Événement invalide ou en double")
        seen_events.add((provider,identifier))
        events[doc][identifier]=code
    # Older v1 exports contain no event index. Never accept a partially
    # indexed export or infer that an event was delivered from an index.
    if "event_index_version" in bundle and (type(bundle["event_index_version"]) is not int or
            bundle["event_index_version"]!=1 or not isinstance(bundle.get("transmission_events"),list)):
        raise ValueError("Format du journal de transmission incohérent")
    if "event_index_version" in bundle or any("event_codes" in record for record in dispatched.values()):
        if any(record.get("event_codes")!=events[doc] for doc,record in dispatched.items()):
            raise ValueError("Historique de transmission incomplet ou incohérent")
    revisions={}
    for row in bundle.get("report_drafts",[]):
        key=(row["report_day"],row["revision"])
        if key in revisions or row["draft"]["date"]!=key[0]:
            raise ValueError("Révision de relevé incohérente")
        revisions[key]="prepared" if row["draft"]["ready"] else "review"
    for job in bundle.get("report_status",[]):
        if job["status"] in ("prepared","review") and revisions.get((job["day"],job["revision"]))!=job["status"]:
            raise ValueError("Relevé attendu absent ou incompatible")
    for doc,(_,digest) in verify_inventory(bundle,entity,issued).items():
        hashes[("pdf_copies",doc,None)]=digest
    return hashes


class FixtureVault:
    def __init__(self,path,key):
        if len(key)!=32:
            raise ValueError("Clé AES-256 séparée requise")
        self.cipher=AESGCM(key)
        self.db=sqlite3.connect(path,isolation_level=None)
        self.db.executescript("""
          pragma secure_delete=on;
          create table if not exists copies(
            entity text not null, object_id text not null, close_date text not null, nonce blob not null,
            ciphertext blob not null, primary key(entity,object_id));
          create table if not exists holds(
            entity text not null,object_id text not null,held integer not null check(held in (0,1)), reason text not null,
            primary key(entity,object_id));
          create table if not exists purge_receipts(
            entity text not null,object_id text not null,at_date text not null,sha256 text not null,primary key(entity,object_id));
        """)

    @contextmanager
    def transaction(self):
        self.db.execute("begin immediate")
        try:
            yield
        except BaseException:
            self.db.rollback()
            raise
        self.db.commit()

    @staticmethod
    def context(entity,object_id,close):
        return canonical(["clementplane-fixture-v1",str(entity),str(object_id),close])

    def archive(self,entity,object_id,close,payload):
        nonce=os.urandom(12)
        data=self.cipher.encrypt(nonce,payload,self.context(entity,object_id,close.isoformat()))
        with self.transaction():
            if self.db.execute("select 1 from purge_receipts where entity=? and object_id=?",(entity,object_id)).fetchone():
                raise ValueError("Copie déjà purgée")
            self.db.execute("insert into copies values(?,?,?,?,?)",(entity,object_id,close.isoformat(),nonce,data))

    def restore(self,entity,object_id):
        row=self.db.execute("select close_date,nonce,ciphertext from copies where entity=? and object_id=?",(entity,object_id)).fetchone()
        if row is None:
            raise KeyError(object_id)
        close,nonce,ciphertext=row
        return self.cipher.decrypt(nonce,ciphertext,self.context(entity,object_id,close))

    def archive_export(self,entity,object_id,close,bundle):
        verify_export(bundle,entity)
        payload=canonical(bundle)
        self.archive(str(entity),object_id,close,payload)
        return hashlib.sha256(payload).hexdigest()

    def restore_export(self,entity,object_id,receipt):
        payload=self.restore(str(entity),object_id)
        if hashlib.sha256(payload).hexdigest()!=receipt:
            raise ValueError("Empreinte de la copie différente du reçu")
        bundle=json.loads(payload)
        verify_export(bundle,entity)
        return bundle

    def review_hold(self,entity,object_id,held,reason):
        if type(held) is not bool or not reason.strip():
            raise ValueError("Décision de conservation motivée requise")
        with self.transaction():
            self.restore(entity,object_id)
            self.db.execute("insert into holds values(?,?,?,?) on conflict(entity,object_id) do update set held=excluded.held,reason=excluded.reason",
                            (entity,object_id,held,reason))

    def purge_expired_fixture(self,entity,object_id,as_of):
        # The test clock is explicit. This fixture has no deployed scheduled purge.
        with self.transaction():
            row=self.db.execute("""select c.close_date,h.held from copies c left join holds h using(entity,object_id)
                where c.entity=? and c.object_id=?""",(entity,object_id)).fetchone()
            if not row or row[1]!=0 or as_of<=accounting_expiry(date.fromisoformat(row[0])):
                return False
            digest=hashlib.sha256(self.restore(entity,object_id)).hexdigest()
            self.db.execute("insert into purge_receipts values(?,?,?,?)",(entity,object_id,as_of.isoformat(),digest))
            self.db.execute("delete from copies where entity=? and object_id=?",(entity,object_id))
            self.db.execute("delete from holds where entity=? and object_id=?",(entity,object_id))
            return True

    def close(self):
        self.db.close()

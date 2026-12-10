"""Portable offline store for fictional acceptance data. Key supplied separately by the operator."""
import base64
import calendar
from contextlib import contextmanager
from datetime import date
import hashlib
import json
import os
import sqlite3

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()


def accounting_expiry(close):
    year=close.year+10
    return date(year,close.month,min(close.day,calendar.monthrange(year,close.month)[1]))


def verify_export(bundle,entity):
    if bundle.get("format")!="clementplane-billing-fixture-v1" or str(bundle["entity"]["id"])!=str(entity):
        raise ValueError("Émetteur ou format inattendu")
    hashes={}
    for section,data_key,id_key in (("archives","base64","document_id"),("evidence","base64","id"),("dispatches","xml_base64","document")):
        for record in bundle.get(section,[]):
            if section=="dispatches" and record["sha256"] is None and record[data_key] is None:
                continue
            raw=base64.b64decode("".join(record[data_key].split()),validate=True)
            actual=hashlib.sha256(raw).hexdigest()
            if actual!=record["sha256"]:
                raise ValueError("Empreinte invalide")
            key=(section,str(record[id_key]),record.get("format"))
            if key in hashes:
                raise ValueError("Entrée en double")
            hashes[key]=actual
    required={str(d["id"]) for d in bundle["documents"] if d["status"]=="issued"}
    archived={k[1] for k in hashes if k[0]=="archives" and k[2]=="snapshot-json-v1"}
    if required!=archived:
        raise ValueError("Archive manquante ou inattendue")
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

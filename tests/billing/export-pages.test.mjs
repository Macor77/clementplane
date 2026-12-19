import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {setImmediate} from 'node:timers/promises';
import {collectExport} from '../../services/billing/export-pages.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const entity=randomUUID(),ticket=randomUUID(),scope={entity_id:entity};

// Keep an independent unpaged copy for comparison with the reconstructed JSON.
function fixture(large=false,pdfCount=0){
  const party={name:'Établissement fictif',address:'Allée des Érables',siren:'000000001'};
  const series={prefix:'FA-',min_digits:4};
  const source={format:'clementplane-billing-fixture-v1',entity:{id:entity,...party},beneficiary_iban:null,
    recovery_index_version:2,event_index_version:1,
    access_history:[{...scope,change:'series.INSERT',details:{...series,last_value:0,date:null}}],
    series:{...scope,...series,last_value:3,last_issue_date:'2026-12-13'},
    exports:[{...scope,id:ticket,requested_by:randomUUID(),requested_at:'2026-12-14T09:00:00Z'}],
    documents:[],archives:[],customers:[],bank_history:[],actions:[],events:[],missions:[],applied_deposits:[],
    sandbox_attempts:[],transmission_events:[],report_drafts:[],report_status:[],sandbox_links:[]};
  if(pdfCount){
    source.recovery_index_version=3;
    source.pdf_copies=[];
  }
  for(let n=1;n<=3;n++){
    const id=randomUUID(),number='FA-000'+n,issued_on='2026-12-1'+n;
    const snapshot={simulation:true,kind:'invoice',number,issued_on,issued_at:issued_on+'T12:00:00Z',
      seller:party,buyer:party,amounts:{net:10,tax:2,gross:12,lines:[],vat_breakdown:{}}};
    if(n<=pdfCount)snapshot.pdf_archive=1;
    source.documents.push({...scope,id,status:'issued',kind:snapshot.kind,number,snapshot});
    const bytes=Buffer.from(JSON.stringify(snapshot));
    source.archives.push({document_id:id,format:'snapshot-json-v1',sha256:hash(bytes),base64:bytes.toString('base64')});
    if(n<=pdfCount){
      const file=Buffer.concat([Buffer.from('%PDF-1.7\n'),randomBytes(large&&n===1?524288+117:80),Buffer.from('\n%%EOF\r\n')]);
      source.pdf_copies.push({...scope,document_id:id,source_sha256:hash(bytes),sha256:hash(file),base64:file.toString('base64')});
    }
  }
  // Enough small objects to exercise the item limit before the byte limit.
  if(large)for(let i=0;i<32;i++)source.documents.push({...scope,id:randomUUID(),number:null,status:'draft'});
  const [{id:first},{id:second},{id:third}]=source.documents;
  const xml=Buffer.from('<facture>Démo n°1</facture>'),manual=Buffer.from('<facture>Dépôt n°2</facture>');
  source.dispatches=[
    {id:randomUUID(),document:first,plan:{channel:'platform'},event_codes:{},sha256:hash(xml),xml_base64:xml.toString('base64')},
    {id:randomUUID(),document:third,plan:{channel:'email'},event_codes:{},sha256:null,xml_base64:null}
  ];
  source.manual_handoffs=[{...scope,document_id:second,phase:'reserved',day:null,reference:null,
    sha256:hash(manual),xml_base64:manual.toString('base64')}];
  const proof=randomBytes(large?1048576+37:127),proofId=randomUUID();
  source.evidence=[{id:proofId,document_id:first,at:'2026-12-14T08:00:00Z',name:'Reçu.pdf',kind:'application/pdf',
    sha256:hash(proof),base64:proof.toString('base64')}];
  source.recovery_index={...scope,counts:Object.fromEntries(Object.entries(source)
    .filter(([,rows])=>Array.isArray(rows)).map(([k,rows])=>[k,rows.length])),
    archives:Object.fromEntries(source.archives.map(a=>[a.document_id,a.sha256])),
    dispatches:{[first]:['platform',hash(xml)],[third]:['email',null]},payments:{},
    evidence:{[proofId]:[first,hash(proof)]},manual_handoffs:{[second]:[hash(manual),'reserved',null,null]}};

  if(pdfCount)source.recovery_index.pdf_copies=Object.fromEntries(
    source.pdf_copies.map(p=>[p.document_id,[p.source_sha256,p.sha256]]));
  const bundle=structuredClone(source),blobs=new Map();
  function descriptor(section,id,bytes){
    blobs.set(section+'/'+id,bytes);
    return {id,bytes:bytes.length,sha256:hash(bytes)};
  }
  bundle.documents=bundle.documents.map(doc=>descriptor('documents',doc.id,Buffer.from(JSON.stringify(doc))));
  for(const [section,key,field] of [
    ['archives','document_id','base64'],['evidence','id','base64'],['pdf_copies','document_id','base64'],
    ['dispatches','document','xml_base64'],['manual_handoffs','document_id','xml_base64']
  ]){
    for(const row of bundle[section]||[]){
      if(row[field]===null)continue;
      row[field]=descriptor(section,row[key],Buffer.from(row[field],'base64'));
    }
  }
  return {source,blobs,start:{...scope,export_id:ticket,bundle}};
}

function trial(large=false,pdfCount=0){
  const {source,blobs,start}=fixture(large,pdfCount),controller=new AbortController(),pages=[],progress=[];
  let active=false,begun=false,closed=false;
  async function run(intercept=()=>{}){
    async function request(name,args,signal){
      assert.equal(signal,controller.signal);
      assert.equal(active,false,'préchargement en parallèle');
      assert.equal(closed,false,'requête après le contrôle final');
      active=true;
      try{
        await setImmediate();
        if(!begun){
          assert.equal(name,'export_begin');assert.deepEqual(args,{p_entity:entity});
          begun=true;return start;
        }
        assert.equal(name,'export_page');assert.equal(args.p_entity,entity);assert.equal(args.p_export,ticket);
        const queries=args.p_items;
        assert.ok(Array.isArray(queries)&&queries.length<=32);
        assert.ok(queries.reduce((sum,q)=>sum+q.length,0)<=524288);
        pages.push(queries);closed=!queries.length;
        const items=queries.map(({section,id,offset,length,sha256})=>{
          const bytes=blobs.get(section+'/'+id);
          assert.ok(bytes);assert.equal(sha256,hash(bytes));
          assert.ok(Number.isInteger(offset)&&offset>=0&&Number.isInteger(length)&&length>0&&offset+length<=bytes.length);
          // PostgreSQL folds base64 output at 76 characters.
          const base64=bytes.subarray(offset,offset+length).toString('base64').replace(/.{76}/g,'$&\n');
          return {section,id,offset,base64};
        });
        const response={...scope,export_id:ticket,items};
        intercept(response,controller);return response;
      }finally{active=false;}
    }
    return collectExport(entity,request,controller.signal,(done,total)=>progress.push([done,total]));
  }
  return {run,source,blobs,start,pages,progress,controller};
}

test('export paginé fidèle, séquentiel et borné, avec contrôle final et progression en octets',async()=>{
  const {run,source,blobs,pages,progress}=trial(true);
  const result=await run();
  assert.ok(result instanceof Blob);assert.equal(result.type,'application/json');
  assert.deepEqual(JSON.parse(await result.text()),source);
  assert.deepEqual(pages.at(-1),[]);
  assert.ok(pages.flat().filter(q=>q.section==='evidence').length>=3);
  const total=[...blobs.values()].reduce((sum,bytes)=>sum+bytes.length,0);
  let done=0;
  assert.deepEqual(progress,pages.slice(0,-1).map(group=>{
    for(const {length} of group)done+=length;
    return [done,total];
  }));
  assert.equal(done,total);
});

test('export v3 mixte, deux PDF dont un réparti sur deux lots, une ancienne pièce et des brouillons',async()=>{
  const {run,source,pages}=trial(true,2);
  const result=await run();
  assert.deepEqual(JSON.parse(await result.text()),source);
  const first=source.pdf_copies[0].document_id;
  const parts=pages.flat().filter(q=>q.section==='pdf_copies'&&q.id===first);
  assert.equal(parts.length,2);
  assert.equal(parts[1].offset,parts[0].length);
  assert.deepEqual(pages.at(-1),[]);
});

for(const [label,change] of [
  ['autre entreprise',b=>b.pdf_copies[0].entity_id=randomUUID()],
  ['entreprise absente',b=>delete b.pdf_copies[0].entity_id],
  ['PDF trop grand',b=>b.pdf_copies[0].base64.bytes=8*1024*1024+1],
  ['deux PDF pour la même pièce',b=>b.pdf_copies[1]=b.pdf_copies[0]],
  ['descripteurs permutés',b=>{const [a,c]=b.pdf_copies;[a.base64,c.base64]=[c.base64,a.base64];}],
  ['empreinte PDF sans correspondance',b=>b.recovery_index.pdf_copies[b.pdf_copies[0].document_id][1]='a'.repeat(64)],
  ['identifiant en trop dans l’inventaire',b=>b.recovery_index.pdf_copies[randomUUID()]=[]],
  ['mauvais original malgré un index concordant',b=>{
    const [a,c]=b.pdf_copies;
    a.source_sha256=b.recovery_index.pdf_copies[a.document_id][0]=c.source_sha256;
  }],
  ['archive absente',b=>{b.archives.shift();b.recovery_index.counts.archives--;}],
  ['format d’archive différent',b=>b.archives[0].format='texte'],
  ['pièce absente',b=>{b.documents.shift();b.recovery_index.counts.documents--;}],
  ['v3 sans collection',b=>{delete b.pdf_copies;delete b.recovery_index.counts.pdf_copies;}],
  ['v2 avec des PDF',b=>b.recovery_index_version=2],
  ['v3 sans PDF',b=>{b.pdf_copies=[];b.recovery_index.pdf_copies={};b.recovery_index.counts.pdf_copies=0;}]
]){
  test('refus avant lecture des PDF si '+label,async()=>{
    const {run,pages,start}=trial(false,2);
    change(start.bundle);
    await assert.rejects(run(),/Export interrompu/);
    assert.equal(pages.length,0);
  });
}

for(const [label,change] of [
  ['rétrogradation vers la v2',b=>{
    b.recovery_index_version=2;
    delete b.pdf_copies;delete b.recovery_index.counts.pdf_copies;delete b.recovery_index.pdf_copies;
  }],
  ['PDF manquant pour une pièce marquée',b=>{
    const removed=b.pdf_copies.pop();delete b.recovery_index.pdf_copies[removed.document_id];
    b.recovery_index.counts.pdf_copies--;
  }],
  ['marqueur absent sur la pièce',(_,doc)=>delete doc.snapshot.pdf_archive],
  ['marqueur texte',(_,doc)=>doc.snapshot.pdf_archive='1'],
  ['brouillon avec PDF',(_,doc)=>doc.status='draft'],
  ['données différentes entre la pièce et son archive',(_,doc)=>doc.snapshot.amounts.gross=180],
  ['marqueur absent sur l’archive',(_,doc,snapshot)=>delete snapshot.pdf_archive],
  ['PDF sans en-tête',(_,doc,snapshot,file)=>file[0]=0],
  ['PDF tronqué',(_,doc,snapshot,file)=>file[file.length-3]=0]
]){
  test('refus de la restitution si '+label,async()=>{
    const {run,pages,blobs,start}=trial(false,2),b=start.bundle;
    const [d]=b.documents,[p]=b.pdf_copies,[a]=b.archives;
    const doc=JSON.parse(blobs.get('documents/'+d.id));
    const snapshot=JSON.parse(blobs.get('archives/'+d.id));
    const file=blobs.get('pdf_copies/'+d.id);
    change(b,doc,snapshot,file);
    // Keep the digests in sync so each test targets the cross-checks, not byte corruption.
    for(const [section,ref,bytes] of [
      ['documents',d,Buffer.from(JSON.stringify(doc))],
      ['archives',a.base64,Buffer.from(JSON.stringify(snapshot))],
      ['pdf_copies',p.base64,file]
    ]){
      blobs.set(section+'/'+d.id,bytes);
      ref.sha256=hash(bytes);ref.bytes=bytes.length;
    }
    b.recovery_index.archives[d.id]=a.sha256=p.source_sha256=a.base64.sha256;
    p.sha256=p.base64.sha256;
    if(b.pdf_copies)b.recovery_index.pdf_copies[d.id]=[p.source_sha256,p.sha256];
    await assert.rejects(run(),/Export interrompu/);
    assert.ok(pages.length>0&&pages.at(-1).length>0);
  });
}

for(const [label,change] of [
  ['contenu altéré à longueur égale',page=>{
    const item=page.items.find(q=>q.section==='evidence'),bytes=Buffer.from(item.base64,'base64');
    bytes[0]^=1;item.base64=bytes.toString('base64');
  }],
  ['ordre inversé',page=>page.items.reverse()],
  ['élément manquant',page=>page.items.pop()],
  ['décalage incorrect',page=>page.items[0].offset++],
  ['autre entreprise',page=>page.entity_id=randomUUID()],
  ['mauvais ticket',page=>page.export_id=randomUUID()]
]){
  test('refus du lot si '+label,async()=>{
    const {run,pages}=trial();
    await assert.rejects(run(change),/Export interrompu/);
    assert.equal(pages.length,1);
  });
}

for(const [label,change] of [
  ['ticket absent du journal',bundle=>bundle.exports[0].id=randomUUID()],
  ['compteur erroné',bundle=>bundle.recovery_index.counts.documents++],
  ['empreinte du justificatif incohérente',bundle=>bundle.evidence[0].base64.sha256='0'.repeat(64)]
]){
  test('arrêt avant la première page si '+label,async()=>{
    const {run,pages,start}=trial();
    change(start.bundle);
    await assert.rejects(run(),/Export interrompu/);
    assert.equal(pages.length,0);
  });
}

test('aucun fichier si les droits sont révoqués au dernier contrôle',async()=>{
  const {run,pages}=trial();
  await assert.rejects(run(({items})=>{
    if(!items.length)throw Error('BILLING_OWNER_MFA_REQUIRED');
  }),/BILLING_OWNER_MFA_REQUIRED/);
  assert.ok(pages[0].length);assert.deepEqual(pages.at(-1),[]);
});

test('une réponse tardive après annulation ne déclenche ni progression ni requête supplémentaire',async()=>{
  const {run,pages,progress}=trial(true);
  await assert.rejects(run((_,controller)=>controller.abort()),{name:'AbortError'});
  assert.equal(pages.length,1);assert.ok(pages[0].length);
  assert.deepEqual(progress,[]);
});

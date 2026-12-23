import {PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject} from 'pdf-lib';
import {displayDate, frameworkLabel, interventionDetails, kinds, money, operationLabel, regimes, servicePeriod} from './display.mjs';
import {identityLines, issuerName, taxNotices} from './invoice-identity.mjs';

const WIDTH = 595.28, HEIGHT = 841.89, LEFT = 40, RIGHT = WIDTH - LEFT, CONTENT = RIGHT - LEFT, BOTTOM = 59;
const ink = rgb(.075,.145,.22), muted = rgb(.25,.33,.40), accent = rgb(.09,.30,.39);
const tint = rgb(.93,.96,.97), border = rgb(.79,.84,.86), white = rgb(1,1,1);
const price = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:4});
const decimal = new Intl.NumberFormat('fr-FR',{maximumFractionDigits:4});
const clean = value => String(value ?? '').normalize('NFC').replace(/[\u00a0\u202f]/g,' ').replace(/\r\n?/g,'\n');

function wrap(value, font, size, width) {
  const output = [];
  for (const paragraph of clean(value).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && font.widthOfTextAtSize(line+' '+word,size)>width) {
        output.push(line);
        line = '';
      }
      if (font.widthOfTextAtSize(word,size)<=width) {
        line = line ? line+' '+word : word;
      } else {
        for (const ch of word) {
          if (line && font.widthOfTextAtSize(line+ch,size)>width) {
            output.push(line);
            line = '';
          }
          line += ch;
        }
      }
    }
    output.push(line);
  }
  return output;
}

// Only the normalized opaque RGB bitmap is embedded; the original upload is never included.
function embedLogo(doc, page, logo) {
  if (!logo) return;
  const {w,h,rgb:encoded} = logo;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 || w*h>1024*1024 || encoded?.length!==4*w*h) {
    throw new Error('Logo de facturation invalide');
  }
  const bytes = Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
  const image = doc.context.flateStream(bytes,{Type:'XObject',Subtype:'Image',ColorSpace:'DeviceRGB',
    BitsPerComponent:8,Width:w,Height:h});
  const key = page.node.newXObject('Logo',doc.context.register(image));
  const scale = Math.min(115/w,44/h);
  page.pushOperators(pushGraphicsState(),concatTransformationMatrix(w*scale,0,0,h*scale,RIGHT-w*scale,HEIGHT-78),drawObject(key),popGraphicsState());
}

export async function renderPrintInvoice(s,{issued=false}={}) {
  if (issued && (s.simulation!==false || !s.number || !s.issued_on || !['invoice','credit'].includes(s.kind))) {
    throw Error('BILLING_INVALID_SNAPSHOT');
  }
  const doc = await PDFDocument.create({updateMetadata:false});
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const title = kinds[s.kind], number = s.number || 'Brouillon';
  doc.setTitle(title+' '+number);
  doc.setProducer(issued?'Clementplane':'Clementplane · recette');
  if (s.issued_at) doc.setCreationDate(new Date(s.issued_at));

  let page, y;
  function text(value,x,baseline,size=10,font=regular,color=ink) {
    page.drawText(clean(value),{x,y:baseline,size,font,color});
  }
  function right(value,end,baseline,size=10,font=regular,color=ink) {
    text(value,end-font.widthOfTextAtSize(clean(value),size),baseline,size,font,color);
  }
  function rule(baseline) {
    page.drawLine({start:{x:LEFT,y:baseline},end:{x:RIGHT,y:baseline},thickness:.6,color:border});
  }
  function newPage() {
    page = doc.addPage([WIDTH,HEIGHT]);
    y = HEIGHT-41;
    if (doc.getPageCount()>1) {
      text(title+' · '+number,LEFT,y,11,bold);
      y -= 13;
      rule(y);
      y -= 18;
    }
  }
  function room(height) {
    if (y-height < BOTTOM) newPage();
  }
  function paragraph(value,{size=9.5,font=regular,color=ink,gap=4}={}) {
    if (!value) return;
    for (const line of wrap(value,font,size,CONTENT)) {
      room(size+4);
      text(line,LEFT,y-size,size,font,color);
      y -= size+4;
    }
    y -= gap;
  }

  newPage();
  embedLogo(doc,page,s.seller.print_identity?.logo);
  text(title,LEFT,y-22,27,bold);
  const badge=s.number?'N° '+s.number:'Brouillon · Numéro attribué à l’émission';
  const face=s.number?bold:regular;
  const maxWidth=CONTENT-(s.seller.print_identity?.logo?127:0);
  text(badge,LEFT,y-43,Math.min(s.number?15:12,maxWidth/face.widthOfTextAtSize(badge,1)),face,accent);
  y -= 61;
  rule(y);
  y -= 11;
  const dates = [['ÉMISSION',s.issued_on ? displayDate(s.issued_on) : 'Brouillon'],
    ['ÉCHÉANCE',displayDate(s.due_date)],['OPÉRATION',operationLabel(s)]];
  dates.forEach(([label,value],i)=>{
    const x = LEFT + i*143;
    text(label,x,y-7,8,bold,muted);
    text(value,x,y-22,10,regular);
  });
  y -= 42;

  // Prepare both address blocks with the same line metrics, so long legal names and seats flow together.
  const gap = 18, column = (CONTENT-gap)/2;
  const details = party => [party.address,party.siren && 'SIREN '+party.siren,
    party.vat_number && 'TVA intracom. '+party.vat_number, party.country].filter(Boolean);
  function partyRows(label,name,items) {
    const rows = [{value:label,font:bold,size:8,color:muted,gap:5}];
    for (const [value,font,size,space] of [[name,bold,12,3],...items.map(item=>[item,regular,9.5,0])]) {
      if (!value) continue;
      const lines = wrap(value,font,size,column-20);
      lines.forEach((value,i)=>rows.push({value,font,size,gap:i===lines.length-1 ? space : 0}));
    }
    return rows;
  }
  const parties = [
    partyRows('ÉMETTEUR',issuerName(s),[...details(s.seller),...identityLines(s)]),
    partyRows('CLIENT FACTURÉ',s.buyer.name,[...details(s.buyer),
      s.buyer.office && s.buyer.office.trim()!==s.buyer.address?.trim() && 'Siège · '+s.buyer.office].filter(Boolean))
  ];
  function padParties(height) {
    for (let j=0;j<2;j++) page.drawRectangle({x:LEFT+j*(column+gap),y:y-height,width:column,height,color:tint});
    y -= height;
  }
  padParties(8);
  for (let i=0;i<Math.max(...parties.map(rows=>rows.length));i++) {
    const rows = parties.map(rows=>rows[i]);
    const height = Math.max(...rows.filter(Boolean).map(r=>r.size+3+r.gap));
    room(height);
    rows.forEach((r,j)=>{
      const x = LEFT+j*(column+gap);
      page.drawRectangle({x,y:y-height,width:column,height,color:tint});
      if (r) text(r.value,x+10,y-r.size,r.size,r.font,r.color||ink);
    });
    y -= height;
  }
  padParties(6);
  y -= 15;
  if (s.ship_to) {
    const {street,postal,city,country} = s.ship_to;
    const address = [street,[postal,city].filter(Boolean).join(' '),country].filter(Boolean).join(' · ');
    if (address) paragraph('Adresse de livraison · '+address);
  }
  if (!s.amounts.lines.some(l=>l.service_dates) && s.service_date) paragraph(servicePeriod(s));
  paragraph(frameworkLabel(s));
  if (s.original_number) paragraph('Pièce d’origine · '+s.original_number+(s.original_date?' du '+displayDate(s.original_date):''));
  if (s.reference) paragraph('Référence client / bon de commande · '+s.reference);

  const cols = [205,73,80,61,CONTENT-419];
  const starts = cols.map((_,i)=>LEFT+cols.slice(0,i).reduce((a,b)=>a+b,0));
  const labels = ['Désignation','Qté / unité','P.U. HT','TVA','Montant HT'];
  function tableHeader() {
    page.drawRectangle({x:LEFT,y:y-24,width:CONTENT,height:24,color:accent});
    labels.forEach((v,i)=>i===0?text(v,LEFT+7,y-15,9,bold,white):right(v,starts[i]+cols[i]-7,y-15,9,bold,white));
    y -= 24;
  }
  let headerNeeded = true;
  for (const l of s.amounts.lines) {
    const extra = interventionDetails(l);
    if(l.line_note?.trim())extra.unshift(l.line_note.trim());
    if (s.amounts.category==='mixed') extra.unshift(l.nature==='goods'?'Livraison de biens':'Prestation de services');
    if (Number(l.discount_pct)>0) extra.push('Remise · '+decimal.format(l.discount_pct)+' %');
    if (l.regime && l.regime!=='standard') extra.push(regimes[l.regime]);
    const cells = [
      [[l.label,bold,10],...extra.map(value=>[value,regular,9])],
      [[decimal.format(l.quantity),regular,10],[l.unit,regular,9]],
      [[price.format(l.unit_price),regular,9.5]],
      [[decimal.format(l.vat_rate)+' %',regular,9.5]],
      [[money(l.net),bold,10]]
    ].map((parts,i)=>parts.flatMap(([value,font,size])=>wrap(value,font,size,cols[i]-14).map(value=>({value,font,size}))));
    const rowCount = Math.max(...cells.map(c=>c.length));
    const maxHeight = HEIGHT-110-BOTTOM-24;
    const rowHeight = rowCount*13+9;
    const needed = rowHeight>maxHeight ? 35 : rowHeight;
    if (y-needed-(headerNeeded?24:0)<BOTTOM) {newPage(); headerNeeded=true;}
    if (headerNeeded) {tableHeader(); headerNeeded=false;}
    y -= 5;
    for (let row=0; row<rowCount; row++) {
      if (y-13<BOTTOM) {newPage(); tableHeader(); y-=5;}
      cells.forEach((cell,i)=>{
        const entry = cell[row];
        if (!entry) return;
        const {value,font,size} = entry;
        if (i===0) text(value,LEFT+7,y-10,size,font,row===0?ink:muted);
        else right(value,starts[i]+cols[i]-7,y-10,size,font,ink);
      });
      y -= 13;
    }
    y -= 4; rule(y);
  }
  y -= 12;
  for (const deposit of s.amounts.deposits || []) {
    paragraph('Acompte déduit · '+deposit.number+' · '+money(deposit.amounts.gross)+' TTC');
  }
  const bands = Object.values(s.amounts.vat_breakdown || {});
  if (bands.length) {
    room(30);
    paragraph('Ventilation de TVA',{size:9,font:bold,gap:1});
    for (const b of bands) {
      paragraph(regimes[b.regime]+' · '+decimal.format(b.rate)+' %   |   Base HT '+money(b.net)+'   |   TVA '+money(b.tax),{size:9,color:muted,gap:0});
    }
    y -= 9;
  }
  room(71);
  for (const [label,amount] of [['Total HT',s.amounts.net],['Total TVA',s.amounts.tax]]) {
    text(label,RIGHT-207,y-9,9.5);
    right(money(amount),RIGHT-9,y-9,10);
    y -= 17;
  }
  page.drawRectangle({x:RIGHT-217,y:y-31,width:217,height:31,color:tint});
  text('Total TTC',RIGHT-207,y-20,12,bold);right(money(s.amounts.gross),RIGHT-9,y-20,13,bold);
  y -= 46;

  const iban = s.amounts.transfer_iban;
  const terms = [s.terms,s.discount_notice,s.penalty_notice,s.recovery_notice].filter(Boolean);
  if (terms.length || iban) {
    room(32);
    paragraph('Règlement',{font:bold,size:11,gap:2});
    if (iban) paragraph('Virement · IBAN '+iban.match(/.{1,4}/g).join(' '));
    for (const t of terms) paragraph(t,{gap:1});
    y -= 5;
  }
  const notes = [...taxNotices(s),s.notices,s.notes,issued && s.credit_reason && s.notes!==s.credit_reason?'Motif de l’avoir · '+s.credit_reason:null].filter(Boolean);
  if (notes.length) {
    room(32);
    paragraph('Mentions',{font:bold,size:11,gap:2});
    for (const value of notes) paragraph(value,{gap:1});
  }
  const pages = doc.getPages();
  pages.forEach((p,i)=>{
    page=p;
    rule(43);
    text(issued?'Clementplane · '+number:'Simulation Clementplane · Sans transmission',LEFT,28,8,regular,muted);
    right((i+1)+' / '+pages.length,RIGHT,28,8,bold,muted);
  });
  return doc.save();
}

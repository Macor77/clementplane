import {displayDate,interventionDetails,operationLabel,servicePeriod,frameworkLabel,kinds,money,regimes} from './display.mjs';

function documentRows(s) {
  const values = [
    [kinds[s.kind]+' · '+(s.number || 'Brouillon'),18],
    ['Simulation Clementplane · Sans transmission',10],
    ...((s.version>=2||!s.number)?[
      ['Émission : '+(s.issued_on?displayDate(s.issued_on):'Brouillon')+'     Échéance : '+displayDate(s.due_date),11],
      [s.amounts.lines.some(l=>l.service_dates)?operationLabel(s):operationLabel(s)+' · '+servicePeriod(s),12],[frameworkLabel(s),10],
    ]:[
    ['Émission : '+(s.issued_on?displayDate(s.issued_on):'Brouillon')+'     Prestation : '+displayDate(s.service_date)+'     Échéance : '+displayDate(s.due_date),11],
    ]),
    ['Émetteur',13],[s.seller.name,12],[s.seller.address,11],
    [['SIREN '+s.seller.siren,s.seller.vat_number].filter(Boolean).join(' · '),10],
    ['Client',13],[s.buyer.name,12],[s.buyer.address,11],
    [[s.buyer.siren,s.buyer.vat_number,s.buyer.country].filter(Boolean).join(' · '),10],
    [s.original_number && 'Pièce d’origine : '+s.original_number,11],[s.reference && 'Référence : '+s.reference,11],
  ];
  for (const l of s.amounts.lines) values.push([s.amounts.category==='mixed'?(l.nature==='goods'?'Produit · ':'Service · ')+l.label:l.label,12],...interventionDetails(l).map(value=>[value,10]),[
    l.quantity+' '+l.unit+' × '+money(l.unit_price)+' · remise '+(l.discount_pct||0)+' % · HT '+money(l.net),10],
    [regimes[l.regime]+' · TVA '+l.vat_rate+' % · '+money(l.tax),10]);
  for(const d of s.amounts.deposits||[]) values.push(['Acompte déduit '+d.number+' : '+money(d.amounts.gross),11]);
  for(const band of Object.values(s.amounts.vat_breakdown||{})) values.push([regimes[band.regime]+' · '+band.rate+' % : base '+money(band.net)+' · TVA '+money(band.tax),10]);
  values.push(['Total HT '+money(s.amounts.net),12],['TVA '+money(s.amounts.tax),12],['Total TTC '+money(s.amounts.gross),15],
    ...(s.amounts.transfer_iban?[['Paiement par virement',12],['IBAN · '+s.amounts.transfer_iban.match(/.{1,4}/g).join(' '),11]]:[]),
    [s.terms,11],[s.recovery_notice,10],[s.penalty_notice,10],[s.discount_notice,10],[s.notices,10],[s.notes,10]);
  return values.filter(([txt])=>txt);
}

export async function renderInvoicePdf(snapshot) {
  if (!snapshot.number || snapshot.print_layout === 2) {
    const {renderPrintInvoice} = await import('./invoice-layout.mjs');
    return renderPrintInvoice(snapshot);
  }
  const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
  const doc=await PDFDocument.create({updateMetadata:false});
  const font=await doc.embedFont(StandardFonts.Helvetica);
  const title=(snapshot.number || 'brouillon').replace(/[^a-z0-9_-]/gi,'-');
  doc.setTitle(kinds[snapshot.kind]+' '+title);
  doc.setProducer('Clementplane · recette');
  if(snapshot.issued_at)doc.setCreationDate(new Date(snapshot.issued_at));
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  let page,y;
  const next=()=>{page=doc.addPage([595,842]);page.drawRectangle({x:44,y:805,width:505,height:3,color:rgb(.1,.34,.43)});y=780;};
  next();
  for(const [text,size] of documentRows(snapshot)){
    const lines=String(text).replace(/[\u202f\u00a0]/g,' ').split(/\r?\n/);
    for(const paragraph of lines){
      let current='';
      for(const word of paragraph.split(/\s+/)){
        const candidate=current?current+' '+word:word;
        if(current&&font.widthOfTextAtSize(candidate,size)>505){draw(current);current='';}
        if(font.widthOfTextAtSize(word,size)>505){
          for(const ch of word){if(font.widthOfTextAtSize(current+ch,size)>505){draw(current);current='';}current+=ch;}
        } else current=current?current+' '+word:word;
      }
      draw(current);
    }
    y-=3;
    function draw(line){if(y<52)next();page.drawText(line,{x:44,y,size,font:size>=13?bold:font,color:rgb(.08,.15,.23)});y-=size+4;}
  }
  doc.getPages().forEach((p,i)=>p.drawText((i+1)+' / '+doc.getPageCount(),{x:530,y:26,size:9,font}));
  return doc.save();
}

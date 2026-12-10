import { useState } from 'react';
import { kinds, money, regimes } from './client';

function documentRows(s) {
  const values = [
    [kinds[s.kind]+' · '+(s.number || 'Brouillon'),18],
    ['Simulation Clementplane · Sans transmission',10],
    ['Émission : '+(s.issued_on || 'Brouillon')+'     Prestation : '+(s.service_date || '—')+'     Échéance : '+(s.due_date || '—'),11],
    ['Émetteur',13],[s.seller.name,12],[s.seller.address,11],
    [['SIREN '+s.seller.siren,s.seller.vat_number].filter(Boolean).join(' · '),10],
    ['Client',13],[s.buyer.name,12],[s.buyer.address,11],
    [[s.buyer.siren,s.buyer.vat_number,s.buyer.country].filter(Boolean).join(' · '),10],
    [s.original_number && 'Pièce d’origine : '+s.original_number,11],[s.reference && 'Référence : '+s.reference,11],
  ];
  for (const l of s.amounts.lines) values.push([l.label,12],[
    l.quantity+' '+l.unit+' × '+money(l.unit_price)+' · remise '+(l.discount_pct||0)+' % · HT '+money(l.net),10],
    [regimes[l.regime]+' · TVA '+l.vat_rate+' % · '+money(l.tax),10]);
  for(const d of s.amounts.deposits||[]) values.push(['Acompte déduit '+d.number+' : '+money(d.amounts.gross),11]);
  for(const band of Object.values(s.amounts.vat_breakdown||{})) values.push([regimes[band.regime]+' · '+band.rate+' % : base '+money(band.net)+' · TVA '+money(band.tax),10]);
  values.push(['Total HT '+money(s.amounts.net),12],['TVA '+money(s.amounts.tax),12],['Total TTC '+money(s.amounts.gross),15],
    [s.terms,11],[s.notices,10],[s.notes,10]);
  return values.filter(([txt])=>txt);
}

async function downloadPdf(snapshot) {
  const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
  const doc=await PDFDocument.create();
  const font=await doc.embedFont(StandardFonts.Helvetica);
  const title=(snapshot.number || 'brouillon').replace(/[^a-z0-9_-]/gi,'-');
  doc.setTitle(kinds[snapshot.kind]+' '+title);
  let page,y;
  const next=()=>{page=doc.addPage([595,842]); y=798;};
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
    function draw(line){if(y<52)next();page.drawText(line,{x:44,y,size,font,color:rgb(.08,.15,.23)});y-=size+4;}
  }
  doc.getPages().forEach((p,i)=>p.drawText((i+1)+' / '+doc.getPageCount(),{x:530,y:26,size:9,font}));
  const blob=new Blob([await doc.save()],{type:'application/pdf'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url;a.download='Simulation-'+title+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export default function DocumentPreview({snapshot,onClose}) {
  const [message,setMessage]=useState('');
  return <section className="bill-preview" aria-label="Aperçu de la facture">
    <div className="bill-tools"><button onClick={onClose}>Fermer l’aperçu</button>
      <button onClick={()=>downloadPdf(snapshot).catch(()=>setMessage('Utilise « Imprimer / enregistrer en PDF » pour préserver tous les caractères de ce document.'))}>Télécharger le PDF</button>
      <button onClick={()=>window.print()}>Imprimer / enregistrer en PDF</button></div>
    {message&&<p role="status">{message}</p>}
    <article className="bill-paper">{documentRows(snapshot).map(([v,size],i)=><p key={i} style={{fontSize:size+'pt'}}>{v}</p>)}</article>
  </section>;
}

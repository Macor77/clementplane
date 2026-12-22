// Local rehearsal only. Never infer a provider acknowledgement from a local
// payment, resend a timed-out event, or pair identical payments by amount.
export function previewMovements({entity,invoice,events}){
  if(!entity||!invoice||!Array.isArray(events))throw Error('Contexte incomplet');
  const seen=new Set(),payments=new Map(),rows=[];
  let net=0;
  for(const event of events){
    const {id,kind,source,cents,state}=event;
    if(event.entity!==entity||event.invoice!==invoice||typeof id!=='string'||!id.trim()||seen.has(id))
      throw Error('Mouvement hors périmètre ou en double');
    seen.add(id);
    if(!['local','confirmed','unknown'].includes(state))throw Error('État à vérifier');
    let value,review=false;
    if(kind==='payment'){
      if(!Number.isSafeInteger(cents)||cents<=0||source!=null)throw Error('Montant invalide');
      value=cents;
      payments.set(id,{cents,state,corrected:false});
    }else if(kind==='correction'){
      const payment=payments.get(source);
      if(!payment||payment.corrected||payment.cents!==cents)throw Error('Correction sans règlement concordant');
      payment.corrected=true;
      // A local cancellation is not a negative declaration. Only a verified
      // previous positive movement can be offset with its own signed amount.
      if(payment.state==='local'){
        if(state!=='local')throw Error('Correction sans déclaration');
        continue;
      }
      if(payment.state==='unknown'&&state==='confirmed')throw Error('Original à rapprocher');
      // Keep local or uncertain corrections under review. The calculation
      // itself does not establish that the platform accepted a correction.
      review=state!=='confirmed';
      value=-payment.cents;
    }else throw Error('Type invalide');
    net+=value;
    if(!Number.isSafeInteger(net))throw Error('Montant hors limite');
    rows.push({id,source:source??null,code:'fr:212',amountCents:value,state,review:review||state==='unknown'});
  }
  const active=rows.filter(row=>!(row.state==='local'&&payments.get(row.id)?.corrected));
  return {simulation:true,rows:active,netCents:active.reduce((sum,row)=>sum+row.amountCents,0),needsReview:active.some(row=>row.review)};
}

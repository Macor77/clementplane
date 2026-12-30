import {InvoiceState} from './InvoiceList';
import {invoiceState,paymentProjection} from '../../services/billing/invoice-list.mjs';
import Evidence from './Evidence';
import { useState } from 'react';
import { Field } from './forms';
import { displayDate } from '../../services/billing/display.mjs';
import { useOperation } from './useOperation';
import { formSaved,methods,money,today } from './client';
import { reminderReview } from '../../services/billing/reminder-review.mjs';

const actions = {
  payment: 'Enregistrer un paiement',
  reverse: 'Annuler un encaissement',
  reminder: 'Relancer le client',
  open_case: 'Signaler un litige ou un impayé',
  case_action: 'Ajouter une note interne',
  close_case: 'Terminer le suivi',
};
const cases={unpaid:'Impayé',dispute:'Litige commercial',safeguard:'Sauvegarde',reorganization:'Redressement judiciaire',liquidation:'Liquidation judiciaire'};
const procedures = new Set(['safeguard', 'reorganization', 'liquidation']);
const recorded = {
  payment: 'Paiement enregistré', reverse: 'Encaissement annulé', reminder: 'Envoi de la relance simulé',
  open_case: 'Litige ou impayé signalé', case_action: 'Note interne', close_case: 'Suivi terminé',
};

function paymentLabel(p,index){
  return ['N° '+index,displayDate(p.data.date),money(p.data.amount),methods[p.data.method],p.data.reference].filter(Boolean).join(' · ');
}

function Movement({entity,b,history,client,command,reload,action,done,numbers}) {
  const op=useOperation();
  const [values,set]=useState(()=>({
    date:today(),amount:b.remaining,method:'transfer',reference:'',reason:'',payment_id:'',type:'unpaid',
    agent:'',judgment_date:'',claimed:'',evidence:'',note:'',subject:'Règlement de la facture '+b.number,
    to:client?.billing_email||'',body:'Bonjour,\n\nSauf erreur de ma part, le solde de la facture '+b.number+' est de '+money(b.remaining)+'. Pouvez-vous me confirmer la date prévue de règlement ?\n\nBien cordialement,',
  }));
  const {latest:lastReminder,recent}=reminderReview(history);
  const [acknowledgedReminder,setAcknowledgedReminder]=useState(null);
  const bands=Object.entries(b.vat_breakdown||{});
  const [split,setSplit]=useState({});
  const paid=history.filter(h=>h.kind==='payment'&&!history.some(r=>r.kind==='reverse'&&r.data.payment_id===h.id));
  const selected=paid.find(p=>p.id===values.payment_id);
  const projected=paymentProjection(b,action,action==='reverse'?selected?.data.amount:values.amount);
  const fields={
    payment:[['date','Date réelle d’encaissement',{type:'date',max:today(),required:true}],['amount','Montant (€)',{type:'number',step:'.01',min:'.01',max:b.remaining,required:true}],['method','Mode de règlement',{options:Object.entries(methods)}],['reference','Référence facultative']],
    reverse:[['payment_id','Encaissement à annuler',{options:[['','Choisir'],...paid.map(p=>[p.id,paymentLabel(p,numbers.get(p.id))])],required:true}],['reason','Motif de correction',{required:true}]],
    open_case:[
      ['type','Nature',{options:Object.entries(cases)}],
      ...(procedures.has(values.type) ? [
        ['agent','Mandataire et coordonnées'], ['judgment_date','Date du jugement',{type:'date'}],
        ['claimed','Montant de la créance déjà déclarée (€)',{type:'number',min:0,step:'.01'}],
      ] : []),
      ['note','Observations (facultatif)',{multiline:true}], ['evidence','Référence du justificatif (facultatif)'],
    ],
    case_action:[['note','Note interne',{multiline:true,required:true,placeholder:'Ex. Le service comptable vérifie le bon de commande.'}]],
    close_case:[['note','Pourquoi termines-tu le suivi ?',{multiline:true,required:true}]],
    reminder:[['to','Destinataire',{type:'email',required:true,maxLength:254}],['subject','Objet',{required:true,maxLength:250}],['body','Message de relance',{multiline:true,required:true}]],
  }[action];
  const confirmLabel = {
    reverse: 'Confirmer l’annulation',
    reminder: 'Simuler l’envoi maintenant',
    open_case: 'Confirmer le signalement',
    case_action: 'Enregistrer la note',
    close_case: b.remaining > 0 ? 'Terminer et autoriser les relances' : 'Confirmer la fin du suivi',
  }[action] || 'Enregistrer';
  return <form className="bill-card" onSubmit={e=>{e.preventDefault();const node=e.currentTarget;op.run(async()=>{
    const details=Object.fromEntries(fields.map(([k])=>[k,values[k]]));
    if(action==='payment'||action==='reverse')details.expected_remaining=b.remaining;
    if(action==='reminder'){
      details.previous_reminder=lastReminder?.id??null;
      details.expected_remaining=b.remaining;
      details.acknowledged_recent_reminder=acknowledgedReminder;
    }
    if(action==='payment'&&bands.length>1&&Object.values(split).some(v=>v!=='')) {
      details.rate_allocations=Object.fromEntries(bands.map(([key])=>[key,split[key]||'0']));
    }
    await command('record_action',{p_entity:entity,p_document:b.id,p_kind:action,p_data:details});
    formSaved(node);await reload();done(action==='case_action'?'Note interne enregistrée':recorded[action]);
  });}}><h3>{actions[action]}</h3>
    {action==='reminder'&&<>
      {lastReminder?<p style={{overflowWrap:'anywhere'}}><strong>Dernière relance simulée</strong> le{' '}
        <time dateTime={lastReminder.at}>{new Date(lastReminder.at).toLocaleString('fr-FR',{
          dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris',
        })}</time> à l’adresse <bdi>{lastReminder.data.to}</bdi>.</p>
        :<p>Aucune relance enregistrée pour cette facture.</p>}
      {recent&&<div className="bill-reminder-warning" role="status">
        <p><strong>Une relance récente nécessite une vérification.</strong> Vérifie le dernier destinataire et le solde avant d’en préparer une nouvelle.</p>
        <label><input type="checkbox" required checked={acknowledgedReminder===lastReminder.id}
          onChange={event=>setAcknowledgedReminder(event.target.checked?lastReminder.id:null)}/>{' '}
          J’ai vérifié la dernière relance et je souhaite poursuivre cette simulation.</label>
      </div>}
      <p>Vérifie le destinataire et le message. Cette simulation reste dans l’historique. Aucun e-mail ne sera envoyé.</p>
    </>}
    {action==='open_case'&&<p>Le signalement suspend les relances de cette facture. Le solde reste de {money(b.remaining)}.</p>}
    {action==='case_action'&&<p>Garde une trace d’un appel, d’un accord ou d’une démarche. Cette note reste dans l’historique de ton entreprise et le client ne la reçoit pas.</p>}
    {action==='close_case'&&<p>{b.remaining>0
      ? 'Le solde restera de '+money(b.remaining)+'. Tu pourras de nouveau relancer le client manuellement.'
      : 'La facture est soldée.'} Les notes et les justificatifs resteront consultables.</p>}
    <div className="bill-grid">{fields.map(([key,label,props])=><Field key={key} label={label}
    value={values[key]} onChange={v=>set(s=>({...s,[key]:v}))} {...props}/>)}</div>
    {action==='payment'&&bands.length>1&&<details><summary>Ventiler l’encaissement par TVA</summary>
      {bands.map(([key,band])=><Field key={key} type="number" step=".01" min="0" label={'Montant TTC · '+band.rate+' % · '+band.regime}
        value={split[key]} onChange={v=>setSplit(previous=>({...previous,[key]:v}))}/>)}</details>}
    {(action==='payment'||action==='reverse')&&<div className="bill-payment-preview" role="status">
      {projected?<p><strong>{action==='reverse'?'Après annulation':'Après enregistrement'}</strong>
        {' · '}Encaissé {money(projected.paid)} · Reste à payer {money(projected.remaining)}</p>:
        <p>{action==='reverse'?'Sélectionne le règlement à annuler.':'Saisis un montant positif au centime près, dans la limite de '+money(b.remaining)+'.'}</p>}
      {action==='reverse'&&<p>Le règlement et le motif resteront dans l’historique. Cette annulation ne rembourse pas le client et ne corrige aucune déclaration sur la plateforme.</p>}
    </div>}
    {op.feedback}<div className="bill-tools"><button className="bill-primary"
      disabled={op.busy||((action==='payment'||action==='reverse')&&!projected)||(action==='reminder'&&recent&&acknowledgedReminder!==lastReminder.id)}>{confirmLabel}</button>
    <button type="button" disabled={op.busy} onClick={()=>done()}>Annuler</button></div></form>;
}

export default function Receivables({entity,data,b,buyer,write,command,reload}) {
  const [action,setAction]=useState(''),[notice,setNotice]=useState('');
  function show(next) { setNotice('');setAction(next); }
  function finish(message='') { setNotice(message);setAction(''); }
  const history=data.history.filter(h=>h.entity_id===entity&&h.document_id===b.id),client=data.customers.find(c=>c.id===b.customer_id);
  const numbers=new Map(history.filter(h=>h.kind==='payment').map((p,i)=>[p.id,i+1]));
  const reversed=new Set(history.filter(h=>h.kind==='reverse').map(h=>h.data.payment_id));
  function movementTitle(h){
    if(h.kind==='payment')return 'Règlement n° '+numbers.get(h.id)+(reversed.has(h.id)?' · Annulé':' · Enregistré');
    if(h.kind==='reverse'&&numbers.has(h.data.payment_id))return 'Annulation du règlement n° '+numbers.get(h.data.payment_id);
    return recorded[h.kind];
  }
  const newestFirst = [...history].reverse();
  const followup = b.suspended ? newestFirst.find(h=>h.kind==='open_case') : null;
  return <><article className="inv-overview">
    <div><h2>{b.number} · {buyer}</h2><InvoiceState state={invoiceState(b,today())}/></div>
    <p>Échéance du {displayDate(b.due_date)}</p>
    <div className="inv-sums">
      <span>Facturé TTC <b>{money(b.gross)}</b></span>
      {Number(b.applied)>0&&<span>Avoirs <b>{money(b.applied)}</b></span>}
      <span>Encaissé <b>{money(b.paid)}</b></span>
      <strong>Solde {money(b.remaining)}</strong>
    </div>
  </article>
    {notice&&<p role="status">{notice}.</p>}
    {write&&!action&&<div className="bill-tools inv-actions">
      {b.remaining>0&&<button className="bill-primary" onClick={()=>show('payment')}>{actions.payment}</button>}
      {b.paid>0&&<button onClick={()=>show('reverse')}>{actions.reverse}</button>}
      {!b.suspended&&b.remaining>0&&<>
        <button onClick={()=>show('reminder')}>{actions.reminder}</button>
        <button className="bill-case-trigger" onClick={()=>show('open_case')}>{actions.open_case}</button>
      </>}
    </div>}
    {b.suspended&&<section className="bill-card bill-case-active">
      <h3>{cases[followup?.data.type]||'Litige ou impayé'} · Suivi en cours</h3>
      <p>Les relances sont suspendues pour cette facture.</p>
      {write&&!action&&<div className="bill-tools">
        <button onClick={()=>show('case_action')}>{actions.case_action}</button>
        <button onClick={()=>show('close_case')}>{actions.close_case}</button>
      </div>}
    </section>}
    {action&&<Movement key={action} {...{entity,b,client,history,action,command,reload,numbers}} done={finish}/>}
    <Evidence {...{entity,write,command,reload}} invoice={b} files={data.evidence.filter(f=>f.document_id===b.id)}/>
    <section className="inv-history"><h3>Historique</h3>
      {!newestFirst.length&&<p>Aucun mouvement enregistré.</p>}
      {newestFirst.map(h=><article key={h.id}>
      <div><strong>{movementTitle(h)}</strong><time dateTime={h.at}>{new Date(h.at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'})}</time></div>
      <p>{[h.data.date&&displayDate(h.data.date),h.data.amount!=null?money(h.data.amount):'',methods[h.data.method],h.data.reference,h.data.reason,
        cases[h.data.type],h.data.agent,h.data.judgment_date,h.data.deadline&&'Échéance consignée, sans rappel · '+displayDate(h.data.deadline),
        h.data.claimed&&'Déclaré '+money(h.data.claimed),h.data.note,h.data.evidence,h.data.to,h.data.subject,h.data.body].filter(Boolean).join(' · ')}</p></article>)}</section></>;
}

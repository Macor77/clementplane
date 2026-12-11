import Evidence from './Evidence';
import { useState } from 'react';
import { Field } from './forms';
import { displayDate } from '../../services/billing/display.mjs';
import { useOperation } from './useOperation';
import { formSaved,methods,money,today } from './client';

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

function Movement({entity,b,history,client,command,reload,action,done}) {
  const op=useOperation();
  const [values,set]=useState(()=>({
    date:today(),amount:b.remaining,method:'transfer',reference:'',reason:'',payment_id:'',type:'unpaid',
    agent:'',judgment_date:'',claimed:'',evidence:'',note:'',subject:'Règlement de la facture '+b.number,
    to:client?.billing_email||'',body:'Bonjour,\n\nSauf erreur de ma part, le solde de la facture '+b.number+' est de '+money(b.remaining)+'. Pouvez-vous me confirmer la date prévue de règlement ?\n\nBien cordialement,',
  }));
  const bands=Object.entries(b.vat_breakdown||{});
  const [split,setSplit]=useState({});
  const paid=history.filter(h=>h.kind==='payment'&&!history.some(r=>r.kind==='reverse'&&r.data.payment_id===h.id));
  const fields={
    payment:[['date','Date réelle d’encaissement',{type:'date',max:today(),required:true}],['amount','Montant (€)',{type:'number',step:'.01',min:'.01',max:b.remaining,required:true}],['method','Mode de règlement',{options:Object.entries(methods)}],['reference','Référence facultative']],
    reverse:[['payment_id','Encaissement à annuler',{options:[['','Choisir'],...paid.map(p=>[p.id,p.data.date+' · '+money(p.data.amount)])],required:true}],['reason','Motif de correction',{required:true}]],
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
    reminder:[['to','Destinataire',{type:'email',required:true}],['subject','Objet',{required:true}],['body','Message de relance',{multiline:true,required:true}]],
  }[action];
  const confirmLabel = {
    reminder: 'Simuler l’envoi maintenant',
    open_case: 'Confirmer le signalement',
    case_action: 'Enregistrer la note',
    close_case: b.remaining > 0 ? 'Terminer et autoriser les relances' : 'Confirmer la fin du suivi',
  }[action] || 'Enregistrer';
  return <form className="bill-card" onSubmit={e=>{e.preventDefault();const node=e.currentTarget;op.run(async()=>{
    const details=Object.fromEntries(fields.map(([k])=>[k,values[k]]));
    if(action==='payment'&&bands.length>1&&Object.values(split).some(v=>v!=='')) {
      details.rate_allocations=Object.fromEntries(bands.map(([key])=>[key,split[key]||'0']));
    }
    await command('record_action',{p_entity:entity,p_document:b.id,p_kind:action,p_data:details});
    formSaved(node);await reload();done(action==='case_action'?'Note interne enregistrée':recorded[action]);
  });}}><h3>{actions[action]}</h3>
    {action==='reminder'&&<p>Vérifie le destinataire et le message avant de confirmer. Dans cette démo, l’envoi est simulé et la relance est conservée dans l’historique.</p>}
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
    {op.feedback}<div className="bill-tools"><button className="bill-primary" disabled={op.busy}>{confirmLabel}</button>
    <button type="button" disabled={op.busy} onClick={()=>done()}>Annuler</button></div></form>;
}

export default function Receivables({entity,data,write,command,reload}) {
  const [selected,select]=useState(''),[action,setAction]=useState(''),[notice,setNotice]=useState('');
  function show(next) { setNotice('');setAction(next); }
  function finish(message='') { setNotice(message);setAction(''); }
  const b=data.balances.find(d=>d.id===selected);
  if(!b)return <><h2>Paiements et relances</h2>{!data.balances.length&&<p>Aucune créance à suivre.</p>}
    {data.balances.map(x=><button key={x.id} className="bill-card bill-row bill-open" onClick={()=>{select(x.id);show('');}}><span><strong>{x.number}</strong> · {data.customers.find(c=>c.id===x.customer_id)?.legal_name}
      <small>{x.suspended?'Relances suspendues':Number(x.remaining)===0?'Soldée':x.due_date<today()?'Échue':'À encaisser'}</small></span><strong>{money(x.remaining)}</strong></button>)}</>;
  const history=data.history.filter(h=>h.document_id===selected),client=data.customers.find(c=>c.id===b.customer_id);
  const newestFirst = [...history].reverse();
  const followup = b.suspended ? newestFirst.find(h=>h.kind==='open_case') : null;
  return <><button onClick={()=>select('')}>← Paiements et relances</button><article className="bill-card"><h2>{b.number} · {client?.legal_name}</h2>
    <p>Facturé {money(b.gross)} · Avoirs {money(b.applied)} · Encaissé {money(b.paid)}</p><strong>Solde {money(b.remaining)}</strong>
  </article>
    {notice&&<p role="status">{notice}.</p>}
    {write&&!action&&<div className="bill-tools">
      {b.remaining>0&&<button onClick={()=>show('payment')}>{actions.payment}</button>}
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
    {action&&<Movement key={action} {...{entity,b,client,history,action,command,reload}} done={finish}/>}
    <Evidence {...{entity,write,command,reload}} invoice={b} files={data.evidence.filter(f=>f.document_id===b.id)}/>
    <h3>Historique</h3>{newestFirst.map(h=><article className="bill-card" key={h.id}><strong>{recorded[h.kind]}</strong><small>{new Date(h.at).toLocaleString('fr-FR')}</small>
      <p>{[h.data.date,h.data.amount!=null?money(h.data.amount):'',methods[h.data.method],h.data.reference,h.data.reason,
        cases[h.data.type],h.data.agent,h.data.judgment_date,h.data.deadline&&'Échéance consignée, sans rappel · '+displayDate(h.data.deadline),
        h.data.claimed&&'Déclaré '+money(h.data.claimed),h.data.note,h.data.evidence,h.data.to,h.data.subject,h.data.body].filter(Boolean).join(' · ')}</p></article>)}</>;
}

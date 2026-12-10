import Evidence from './Evidence';
import { useState } from 'react';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { formSaved,methods,money,today } from './client';

const actions={payment:'Enregistrer un paiement',reverse:'Annuler un encaissement',reminder:'Préparer une relance',
  open_case:'Ouvrir un dossier de recouvrement',case_action:'Ajouter une action',close_case:'Clore le dossier'};
const cases={unpaid:'Impayé',dispute:'Litige commercial',safeguard:'Sauvegarde',reorganization:'Redressement judiciaire',liquidation:'Liquidation judiciaire'};

function Movement({entity,b,history,client,command,reload,action,done}) {
  const op=useOperation();
  const [values,set]=useState(()=>({
    date:today(),amount:b.remaining,method:'transfer',reference:'',reason:'',payment_id:'',type:'unpaid',
    agent:'',deadline:'',judgment_date:'',claimed:b.remaining,evidence:'',note:'',subject:'Règlement de la facture '+b.number,
    to:client?.billing_email||'',body:'Bonjour,\n\nSauf erreur de ma part, le solde de la facture '+b.number+' est de '+money(b.remaining)+'. Pouvez-vous me confirmer la date prévue de règlement ?\n\nBien cordialement,',
  }));
  const bands=Object.entries(b.vat_breakdown||{});
  const [split,setSplit]=useState({});
  const paid=history.filter(h=>h.kind==='payment'&&!history.some(r=>r.kind==='reverse'&&r.data.payment_id===h.id));
  const fields={
    payment:[['date','Date réelle d’encaissement',{type:'date',max:today(),required:true}],['amount','Montant (€)',{type:'number',step:'.01',min:'.01',max:b.remaining,required:true}],['method','Mode de règlement',{options:Object.entries(methods)}],['reference','Référence facultative']],
    reverse:[['payment_id','Encaissement à annuler',{options:[['','Choisir'],...paid.map(p=>[p.id,p.data.date+' · '+money(p.data.amount)])],required:true}],['reason','Motif de correction',{required:true}]],
    open_case:[['type','Nature',{options:Object.entries(cases)}],['agent','Mandataire et coordonnées'],['judgment_date','Date du jugement',{type:'date'}],['deadline','Échéance à vérifier',{type:'date'}],['claimed','Créance déclarée (€)',{type:'number',min:0,step:'.01'}],['evidence','Référence du justificatif'],['note','Observations',{multiline:true}]],
    case_action:[['note','Action réalisée',{multiline:true,required:true}],['deadline','Prochaine échéance',{type:'date'}],['evidence','Référence du justificatif']],
    close_case:[['note','Motif de clôture',{multiline:true,required:true}]],
    reminder:[['to','Destinataire',{type:'email',required:true}],['subject','Objet',{required:true}],['body','Message de relance',{multiline:true,required:true}]],
  }[action];
  return <form className="bill-card" onSubmit={e=>{e.preventDefault();const node=e.currentTarget;op.run(async()=>{
    const details=Object.fromEntries(fields.map(([k])=>[k,values[k]]));
    if(action==='payment'&&bands.length>1&&Object.values(split).some(v=>v!=='')) {
      details.rate_allocations=Object.fromEntries(bands.map(([key])=>[key,split[key]||'0']));
    }
    await command('record_action',{p_entity:entity,p_document:b.id,p_kind:action,p_data:details});
    formSaved(node);await reload();done();
  });}}><h3>{actions[action]}</h3><div className="bill-grid">{fields.map(([key,label,props])=><Field key={key} label={label}
    value={values[key]} onChange={v=>set(s=>({...s,[key]:v}))} {...props}/>)}</div>
    {action==='payment'&&bands.length>1&&<details><summary>Ventiler l’encaissement par TVA</summary>
      {bands.map(([key,band])=><Field key={key} type="number" step=".01" min="0" label={'Montant TTC · '+band.rate+' % · '+band.regime}
        value={split[key]} onChange={v=>setSplit(previous=>({...previous,[key]:v}))}/>)}</details>}
    {action==='reminder'&&<p>La simulation conserve le message dans l’historique.</p>}
    {op.feedback}<div className="bill-tools"><button className="bill-primary" disabled={op.busy}>{action==='reminder'?'Enregistrer la relance simulée':'Enregistrer'}</button>
    <button type="button" onClick={done}>Annuler</button></div></form>;
}

export default function Receivables({entity,data,write,command,reload}) {
  const [selected,select]=useState(''),[action,setAction]=useState('');
  const b=data.balances.find(d=>d.id===selected);
  if(!b)return <><h2>Paiements et relances</h2>{!data.balances.length&&<p>Aucune créance à suivre.</p>}
    {data.balances.map(x=><button key={x.id} className="bill-card bill-row bill-open" onClick={()=>{select(x.id);setAction('');}}><span><strong>{x.number}</strong> · {data.customers.find(c=>c.id===x.customer_id)?.legal_name}
      <small>{x.suspended?'Relances suspendues':Number(x.remaining)===0?'Soldée':x.due_date<today()?'Échue':'À encaisser'}</small></span><strong>{money(x.remaining)}</strong></button>)}</>;
  const history=data.history.filter(h=>h.document_id===selected),client=data.customers.find(c=>c.id===b.customer_id);
  return <><button onClick={()=>select('')}>← Paiements et relances</button><article className="bill-card"><h2>{b.number} · {client?.legal_name}</h2>
    <p>Facturé {money(b.gross)} · Avoirs {money(b.applied)} · Encaissé {money(b.paid)}</p><strong>Solde {money(b.remaining)}</strong>
    {b.suspended&&<p>Relances suspendues pour cette créance.</p>}</article>
    {write&&!action&&<div className="bill-tools">{Object.entries(actions).filter(([a])=>{
      if(a==='payment')return b.remaining>0;
      if(a==='reverse')return b.paid>0;
      if(a==='reminder'||a==='open_case')return !b.suspended&&b.remaining>0;
      return b.suspended;
    }).map(([a,label])=><button key={a} onClick={()=>setAction(a)}>{label}</button>)}</div>}
    {action&&<Movement key={action} {...{entity,b,client,history,action,command,reload}} done={()=>setAction('')}/>}
    <Evidence {...{entity,write,command,reload}} invoice={b} files={data.evidence.filter(f=>f.document_id===b.id)}/>
    <h3>Historique</h3>{[...history].reverse().map(h=><article className="bill-card" key={h.id}><strong>{{
      payment:'Paiement enregistré',reverse:'Encaissement annulé',reminder:'Relance simulée',open_case:'Dossier ouvert',case_action:'Action de recouvrement',close_case:'Dossier clos',
    }[h.kind]}</strong><small>{new Date(h.at).toLocaleString('fr-FR')}</small>
      <p>{[h.data.date,h.data.amount!=null?money(h.data.amount):'',methods[h.data.method],h.data.reference,h.data.reason,
        cases[h.data.type],h.data.agent,h.data.judgment_date,h.data.deadline&&'Échéance '+h.data.deadline,
        h.data.claimed&&'Déclaré '+money(h.data.claimed),h.data.note,h.data.evidence,h.data.to,h.data.subject,h.data.body].filter(Boolean).join(' · ')}</p></article>)}</>;
}

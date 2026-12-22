import { useEffect, useRef, useState } from 'react';
import { transmissionLabel } from '../../services/billing/providers/brevo-fixture.mjs';
import {correctionPreview,deliveryStatus} from '../../services/billing/delivery-status.mjs';
import {displayDate,money} from '../../services/billing/display.mjs';
import { rpc } from './client';
import { useOperation } from './useOperation';
import ManualHandoff from './ManualHandoff';

const labels = {
  platform:'Plateforme agréée',email:'E-mail direct',manual:'Accord ou adresse e-mail à vérifier',
  review:'Vérification fiscale nécessaire',chorus:'Secteur public · Chorus Pro',
};
const reasons = {
  goods_territory:'La TVA sur une vente de biens à l’étranger doit être vérifiée.',
  special_goods:'Ce contrat prévoit la validation d’un tiers. Son traitement doit être vérifié avant transmission.',
  routing_or_terms:'Vérifier les adresses de routage et les clauses de règlement avant une nouvelle émission.',
  qualification:'Vérifier le profil fiscal de l’entreprise et du client avant une nouvelle émission.',
  training_exempt:'Formation exonérée avec attestation renseignée.',exemption_review:'Vérifier la portée de l’exonération sur cette prestation.',
  missing_siren:'Le SIREN du client manque sur la pièce.',before_mandate:'Émission antérieure à l’obligation de cet émetteur.',
  b2bint:'Prestation facturée à un client professionnel à l’étranger.',domestic_b2b:'Opération en France entre entreprises.',b2c:'Opération avec un particulier.',
  territoriality_review:'Vérifier le lieu d’imposition et les obligations internationales.',public:'Le client relève de la commande publique.',
};
const checks={
  correction:'Un avoir ou un paiement annulé demande une vérification avant toute déclaration fiscale.',
  allocation:'Vérifie la répartition du paiement entre les taux de TVA avant toute déclaration fiscale.',
  scope:'Vérifie le régime de TVA de cette opération avant toute déclaration fiscale.',
  unavailable:'Le contrôle fiscal est indisponible. Recharge la page pour réessayer.',
};
export default function Delivery(props) {
  return <DocumentDelivery key={props.entity+'/'+props.documentId} {...props}/>;
}

function DocumentDelivery({entity,documentId,command,write,client,invoiceEmail,invoiceEndpoint,check}) {
  const [delivery,setDelivery]=useState(null),[error,setError]=useState(''),op=useOperation();
  const [stale,setStale]=useState(false),generation=useRef(0);
  const [chosen,setChosen]=useState(''),[cc,setCc]=useState([]);
  const addresses=[...(client?.email_consent&&client.billing_email?[{email:client.billing_email,label:'Adresse de facturation'}]:[]),
    ...(client?.contacts||[]).filter(c=>c.invoice_mail&&c.email).map(c=>({email:c.email,label:[c.first,c.last,c.job].filter(Boolean).join(' ')}))];
  const unique=new Map();
  for(const entry of addresses){
    const email=entry.email.trim().toLowerCase();
    if(email&&!unique.has(email))unique.set(email,{...entry,email});
  }
  const recipients=[...unique.values()];
  const to=chosen||recipients.find(c=>c.email===invoiceEmail?.toLowerCase())?.email||recipients[0]?.email||'';
  useEffect(()=>{
    let active=true;
    rpc('delivery',{p_entity:entity,p_document:documentId}).then(result=>{if(active)setDelivery(result);})
      .catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[entity,documentId]);
  const follow=delivery?.state==='simulated'&&delivery?.plan?.channel==='platform';
  useEffect(()=>{
    if(!follow||op.busy||error)return;
    let active=true,reading=false;
    const background=async()=>{
      if(reading||document.visibilityState!=='visible'||navigator.onLine===false)return;
      reading=true;
      const version=generation.current;
      try{
        const result=await rpc('delivery',{p_entity:entity,p_document:documentId});
        if(!active||version!==generation.current)return;
        if(!result){setDelivery(null);setError('Cette pièce n’est plus accessible.');return;}
        setDelivery(result);
        setStale(false);
      }catch{
        if(active&&version===generation.current)setStale(true);
      }finally{reading=false;}
    };
    const timer=setInterval(background,60000);
    window.addEventListener('online',background);
    document.addEventListener('visibilitychange',background);
    return ()=>{
      active=false;
      clearInterval(timer);
      window.removeEventListener('online',background);
      document.removeEventListener('visibilitychange',background);
    };
  },[entity,documentId,follow,error,op.busy]);
  if(error)return <p role="alert">{error}</p>;
  if(!delivery)return null;
  const {plan,state,xml}=delivery;
  const status=stale?null:deliveryStatus(delivery);
  const correction=follow&&status?correctionPreview(delivery,entity,documentId):null;
  function refresh(){
    op.run(async()=>{
      generation.current++;
      let next;
      try{next=await rpc('delivery',{p_entity:entity,p_document:documentId});}
      catch(e){setStale(true);throw e;}
      setStale(false);
      if(!next){setDelivery(null);setError('Cette pièce n’est plus accessible.');return;}
      setDelivery(next);
    },'Suivi actualisé.');
  }
  function download() {
    const url=URL.createObjectURL(new Blob([xml],{type:'application/xml'}));
    const a=document.createElement('a');a.href=url;a.download='Simulation-'+documentId+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="bill-card bill-delivery"><h3>Transmission</h3>
    <p><strong>{labels[plan.channel]}</strong></p>{plan.channel==='platform'&&<>
      {invoiceEndpoint&&<p className="bill-recipient-summary"><span>Adresse sur la facture · <strong>{invoiceEndpoint}</strong></span></p>}
      <p>Cette simulation permet de suivre le dépôt et les contrôles de la plateforme.</p>
    </>}<p>{reasons[plan.reason]}</p>
    {check&&plan.channel!=='review'&&<p role="status">{checks[check]}</p>}
    {plan.channel==='email'&&(state==='simulated'?<div><p>Destinataire · {plan.mail_to||invoiceEmail}</p>
      {plan.mail_cc?.length>0&&<p>En copie · {plan.mail_cc.join(', ')}</p>}</div>:write&&<fieldset className="bill-line"><legend>Destinataires de l’e-mail</legend>
      <label className="bill-field">À<select aria-label="Destinataire principal" value={to} onChange={e=>{setChosen(e.target.value);setCc(cc.filter(x=>x!==e.target.value));}}>
        {recipients.map(c=><option key={c.email} value={c.email}>{[c.label,c.email].filter(Boolean).join(' · ')}</option>)}</select></label>
      {recipients.some(c=>c.email!==to)&&<strong>En copie (facultatif)</strong>}
      {recipients.filter(c=>c.email!==to).map(c=><label key={c.email} className="bill-check"><input type="checkbox" checked={cc.includes(c.email)}
        onChange={e=>setCc(e.target.checked?[...cc,c.email]:cc.filter(x=>x!==c.email))}/>{[c.label,c.email].filter(Boolean).join(' · ')}</label>)}
      {!to&&<p>Complète les adresses autorisées dans la fiche client.</p>}</fieldset>)}
    {state==='simulated'?<p role="status">Transmission simulée · Aucun envoi</p>:
      plan.channel==='platform'?
        <ManualHandoff key={entity+'/'+documentId} entity={entity} documentId={documentId} write={write} busy={op.busy}>
          <button type="button" disabled={op.busy} onClick={()=>op.run(async()=>{
            setDelivery(await command('prepare_delivery',{p_entity:entity,p_document:documentId}));
          })}>Simuler la transmission</button>
        </ManualHandoff>:
        write&&plan.channel==='email'&&<button type="button" disabled={op.busy||!to} onClick={()=>op.run(async()=>{
          setDelivery(await command('prepare_recipients',{p_entity:entity,p_document:documentId,p_to:to,p_cc:cc}));
        })}>Simuler la transmission</button>}
    {stale&&<p role="status">Suivi indisponible. L’historique affiché peut être incomplet. Actualise le suivi pour réessayer.</p>}
    {status&&<div role="status" className={'bill-receipt bill-receipt-'+status.tone}>
      <strong>{status.title}</strong>
      {correction?<div className="bill-payment-gap">
        <dl aria-label="Comparaison des encaissements">
          <div><dt>Signalé à la plateforme</dt><dd>{money(correction.reported)}</dd></div>
          <div><dt>Annulation locale</dt><dd>−{money(-correction.adjustment)}</dd></div>
          <div><dt>Encaissé ici</dt><dd>{money(correction.net)}</dd></div>
        </dl>
        <p>Compare les versements à ton relevé bancaire. Clementplane n’a envoyé aucune correction. Ne redépose pas la facture.</p>
      </div>:<p>{status.detail}</p>}
    </div>}
    {correction&&<details className="bill-correction">
      <summary>Quels versements expliquent cet écart ?</summary>
      <p>La date indiquée est celle du versement initial. L’annulation corrige uniquement le suivi dans Clementplane.</p>
      <dl>
        {correction.rows.map(row=><div key={row.number+'-'+Math.sign(row.amount)}>
          <dt>{row.amount<0?'Annulation du versement':'Versement'} n° {row.number} du {displayDate(row.day)}</dt>
          <dd>{row.amount<0?'−':'+'}{money(Math.abs(row.amount))}</dd>
        </div>)}
        <div><dt>Total conservé dans Clementplane</dt><dd>{money(correction.net)}</dd></div>
      </dl>
      <small>Aucun envoi à la plateforme et aucun remboursement bancaire.</small>
    </details>}
    {delivery.events?.length>0&&<div className="bill-events"><h4>Historique de transmission</h4>
      <ol>{[...delivery.events].reverse().map((event,index)=><li key={index}>
        <time dateTime={event.at}>{new Date(event.at).toLocaleString('fr-FR',{
          dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris',
        })}</time> {transmissionLabel(event.provider,event.code)}</li>)}</ol>
    </div>}
    {state==='simulated'&&<div className="bill-tools">
      {plan.channel==='platform'&&<button type="button" disabled={op.busy} onClick={refresh}>Actualiser le suivi</button>}
      {xml&&<button type="button" onClick={download}>Télécharger le XML UBL</button>}
    </div>}
    {!stale&&op.feedback}</section>;
}

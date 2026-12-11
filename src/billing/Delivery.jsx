import { useEffect, useState } from 'react';
import { transmissionLabel } from '../../services/billing/providers/brevo-fixture.mjs';
import { rpc } from './client';
import { useOperation } from './useOperation';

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
  b2bint:'Service international qualifié, données de transaction à préparer.',domestic_b2b:'Opération en France entre entreprises.',b2c:'Opération avec un particulier.',
  territoriality_review:'Vérifier le lieu d’imposition et les obligations internationales.',public:'Le client relève de la commande publique.',
};
export default function Delivery({entity,documentId,command,write}) {
  const [delivery,setDelivery]=useState(null),[error,setError]=useState(''),op=useOperation();
  useEffect(()=>{
    let active=true;
    rpc('delivery',{p_entity:entity,p_document:documentId}).then(result=>{if(active)setDelivery(result);})
      .catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[entity,documentId]);
  if(error)return <p role="alert">{error}</p>;
  if(!delivery)return null;
  const {plan,state,xml}=delivery;
  function download() {
    const url=URL.createObjectURL(new Blob([xml],{type:'application/xml'}));
    const a=document.createElement('a');a.href=url;a.download='Simulation-'+documentId+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="bill-card bill-delivery"><h3>Transmission</h3>
    <p><strong>{labels[plan.channel]}</strong></p>{plan.channel==='platform'&&<p>La plateforme agréée de ton entreprise transmet la facture à celle de ton client. Tu peux ensuite suivre son traitement ici.</p>}<p>{reasons[plan.reason]}</p>
    {plan.transactions==='b2c'&&<p>Données de transaction à préparer.</p>}
    {plan.payments==='by_rate'&&<p>Les encaissements sont à suivre par taux de TVA.</p>}
    {plan.payments==='review'&&<p>Exigibilité de la TVA à vérifier.</p>}
    {state==='simulated'?<p role="status">Transmission simulée · Aucun envoi</p>:
      write&&['platform','email'].includes(plan.channel)&&<button disabled={op.busy} onClick={()=>op.run(async()=>{
        setDelivery(await command('prepare_delivery',{p_entity:entity,p_document:documentId}));
      })}>Simuler la transmission</button>}
    {xml&&<button onClick={download}>Télécharger le XML UBL</button>} {delivery.events?.length>0&&<ul>{delivery.events.map((event,index)=><li key={index}>
      {new Date(event.at).toLocaleString('fr-FR')} · {transmissionLabel(event.provider,event.code)}</li>)}</ul>}{op.feedback}</section>;
}

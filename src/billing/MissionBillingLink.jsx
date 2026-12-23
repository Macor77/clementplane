import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {issuerLabel,rows,rpc} from './client';
import IssuerPicker from './IssuerPicker';
import {durablePilot} from './config';

export default function MissionBillingLink({origin,id}){
  return <MissionChoice key={origin+'/'+id} origin={origin} id={id}/>;
}

function MissionChoice({origin,id}){
  const [matches,setMatches]=useState([]),[choice,choose]=useState(''),[error,setError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    async function load(){
      const companies=await rows('my_entities',null,'id',signal);
      const candidates=await Promise.all(companies.filter(e=>['owner','editor'].includes(e.permission)).map(async company=>{
        const found=durablePilot?await rpc('mission_options_for_invoice',{p_entity:company.id},signal):
          await rpc('mission_options',{p_entity:company.id,p_only:id},signal);
        const source=found.find(s=>s.origin===origin&&s.mission_id===id);
        if(!source)return null;
        const draft=await rpc('draft_for_mission',{p_entity:company.id,p_origin:origin,p_mission:id},signal);
        return {company,source,draft,shared:companies.length>1};
      }));
      if(!signal.aborted)setMatches(candidates.filter(Boolean));
    }
    load().catch(()=>{if(!signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[origin,id]);
  if(error)return <p>Suivi de facturation indisponible. <Link to="/formateur/facturation">Ouvrir la facturation</Link></p>;
  if(!matches.length)return null;
  const binding=matches.length===1?matches[0]:matches.find(m=>m.company.id===choice);
  return <div className="personal-mission-actions">
    {matches.length>1&&<IssuerPicker companies={matches.map(m=>m.company)} value={choice} onChange={choose}/>}
    {matches.length===1&&binding.shared&&<small>{issuerLabel(binding.company)}</small>}
    {binding&&<MissionAction {...{origin,id}} {...binding}/>}
  </div>;
}

function MissionAction({origin,id,company,source,draft}){
  const state=source.billing_state;
  return <>{state!=='available'&&<span>{{
    external:'Prestation facturée dans un autre logiciel.',partial:'Prestation déjà facturée en partie.',final:'Prestation facturée.',
  }[state]}</span>}
    {['external','final'].includes(state)?<Link to={'/formateur/facturation?emetteur='+company.id}>Voir la facturation</Link>:
    draft?<Link className="button button--primary" to={'/formateur/facturation?piece='+draft+'&emetteur='+company.id}>Reprendre le brouillon</Link>:
    <Link className="button button--primary" to={'/formateur/facturation?piece=new&origine='+origin+'&mission='+id+'&emetteur='+company.id}>{durablePilot?'Préparer un brouillon':'Facturer la prestation'}</Link>}</>;
}

import { useEffect,useState } from 'react';
import { Link } from 'react-router-dom';
import { rows,rpc } from './client';

export default function MissionBillingLink({origin,id}) {
  const [binding,setBinding]=useState(null), [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;setBinding(null);setError(false);
    async function load(){
      const entities=await rows('my_entities');
      const matches=await Promise.all(entities.filter(e=>e.permission!=='reader').map(async e=>{
        const found=await rpc('mission_options',{p_entity:e.id,p_only:id});
        const source=found.find(s=>s.origin===origin);
        const draft=source?await rpc('draft_for_mission',{p_entity:e.id,p_origin:origin,p_mission:id}):null;
        return {entity:e.id,source,draft};
      }));
      if(active)setBinding(matches.find(m=>m.source)||null);
    }
    load().catch(()=>{if(active)setError(true);});
    return()=>{active=false;};
  },[origin,id]);
  if(error)return <p>Suivi de facturation indisponible. <Link to="/formateur/facturation">Ouvrir la facturation</Link></p>;
  if(!binding)return null;
  const state=binding.source.billing_state;
  return <div className="personal-mission-actions">{state!=='available'&&<span>{{
    external:'Prestation facturée dans un autre logiciel.',partial:'Prestation déjà facturée en partie.',final:'Prestation facturée.',
  }[state]}</span>}
    {['external','final'].includes(state)?<Link to={'/formateur/facturation?emetteur='+binding.entity}>Voir la facturation</Link>:
    binding.draft?<Link className="button button--primary" to={'/formateur/facturation?piece='+binding.draft+'&emetteur='+binding.entity}>Reprendre le brouillon</Link>:
    <Link className="button button--primary" to={'/formateur/facturation?piece=new&origine='+origin+'&mission='+id+'&emetteur='+binding.entity}>Facturer la prestation</Link>}</div>;
}

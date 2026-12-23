import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {issuerLabel,rows} from './client';
import {durablePilot} from './config';

export default function DirectoryBillingCustomers({search=''}){
  const [customers,setCustomers]=useState([]),[error,setError]=useState('');
  useEffect(()=>{
    if(durablePilot)return;
    let active=true;
    async function read(){
      const entities=await rows('my_entities');
      const lists=await Promise.all(entities.map(async entity=>(await rows('customers',entity.id))
        .filter(c=>!c.directory_contact_id)
        .map(c=>({...c,issuer:entities.length>1?issuerLabel(entity):null}))));
      if(active)setCustomers(lists.flat());
    }
    read().catch(()=>{if(active)setError('Les fiches de facturation sont momentanément indisponibles.');});
    return ()=>{active=false;};
  },[]);
  const matches=customers.filter(c=>(c.legal_name+' '+(c.billing_email||'')).toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr')));
  if(error)return <p role="status">{error}</p>;
  if(!matches.length)return null;
  return <section><h2>Autres contacts de facturation</h2>{matches.map(c=><p key={c.entity_id+c.id}>
    <Link to={'/formateur/facturation/clients?client='+c.id+'&emetteur='+c.entity_id}>{c.legal_name}
      {c.issuer&&<small style={{display:'block',overflowWrap:'anywhere'}}>{c.issuer}</small>}</Link></p>)}</section>;
}

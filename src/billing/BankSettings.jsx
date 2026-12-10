import {useEffect,useState} from 'react';
import {rows} from './client';
import {useOperation} from './useOperation';

export default function BankSettings({entity,command}){
  const [record,setRecord]=useState(null),[iban,setIban]=useState(''),[error,setError]=useState(''),op=useOperation();
  useEffect(()=>{
    let active=true;
    rows('bank_summary',entity,'entity_id').then(r=>{if(active)setRecord(r[0]||{revision:0});})
      .catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[entity]);
  if(error)return <p role="alert">{error}</p>;
  if(!record)return null;
  return <details className="bill-card"><summary>Coordonnées bancaires de recette</summary>
    {record.suffix&&<p>Compte enregistré ···· {record.suffix}</p>}
    <form onSubmit={e=>{e.preventDefault();op.run(async()=>{
      const revision=await command('set_fixture_bank',{p_entity:entity,p_iban:iban,p_revision:record.revision});
      setRecord({suffix:iban.replace(/ /g,'').slice(-4),revision});setIban('');
    },'Coordonnées de recette enregistrées.');}}>
      <label className="bill-field">IBAN fictif français · code banque 00000
        <input type="password" autoComplete="off" value={iban} required onChange={e=>setIban(e.target.value)}/></label>
      <button disabled={op.busy}>Enregistrer le compte fictif</button>{op.feedback}</form></details>;
}

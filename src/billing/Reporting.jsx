import {useState} from 'react';
import {Field} from './forms';
import {reportRows,today} from './client';
import {prepareReportingDay} from '../../services/billing/reporting.mjs';
import {useOperation} from './useOperation';

export default function Reporting({entity}) {
  const [day,setDay]=useState(today()),[result,setResult]=useState(null),op=useOperation();
  async function prepare(){
    setResult(prepareReportingDay(await reportRows(entity,day),entity,day));
  }
  function download(){
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    a.href=url;a.download='Simulation-reporting-'+day+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <details className="bill-card"><summary>Données de transaction et d’encaissement</summary>
    <Field label="Journée à préparer" type="date" value={day} onChange={v=>{setDay(v);setResult(null);}}/>
    <button disabled={!day||op.busy} onClick={()=>op.run(prepare)}>Préparer le relevé de test</button>{op.feedback}
    {result&&<div><p>{result.review.length?result.review.length+' opération(s) à vérifier.':'Relevé de test préparé.'}</p>
      <button onClick={download}>Télécharger le relevé</button></div>}</details>;
}

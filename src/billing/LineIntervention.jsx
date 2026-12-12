import { Field } from './forms';

export default function LineIntervention({line,onChange}) {
  const dates=line.service_dates;
  const goods=line.nature==='goods';
  const singleLabel=goods?'Date de livraison':'Date de prestation';
  const range=line.period_start!==undefined;
  const updateDay=(index,value)=>onChange({service_dates:dates.map((day,i)=>i===index?value:day)});
  function changeDateMode(){
    if(!range){onChange({period_start:dates[0]||''});return;}
    const distinct=[...new Set([line.period_start,dates[0]].filter(Boolean))];
    onChange({period_start:undefined,service_dates:distinct.length?distinct:['']});
  }
  return <section className="bill-intervention">
    <div className="bill-grid">
      {range?<><Field type="date" label={goods?'Première livraison':'Début de prestation'} value={line.period_start}
        max={dates[0]} onChange={value=>onChange({period_start:value})}/>
        <Field type="date" label={goods?'Dernière livraison':'Fin de prestation'} value={dates[0]}
          min={line.period_start} onChange={value=>updateDay(0,value)}/></>:dates.map((day,index)=><div key={index}>
        <Field type="date" label={dates.length===1?singleLabel:singleLabel+' '+(index+1)} value={day} onChange={value=>updateDay(index,value)}/>
        {dates.length>1&&<button type="button" aria-label={'Retirer la date '+(index+1)} onClick={()=>onChange({service_dates:dates.filter((_,i)=>i!==index)})}>Retirer</button>}
      </div>)}
    </div>
    <div className="bill-tools">{!range&&dates.length<366&&<button type="button" onClick={()=>onChange({service_dates:[...dates,'']})}>Ajouter une date</button>}
      {dates.length===1&&<button type="button" onClick={changeDateMode}>{range?'Saisir des jours distincts':'Saisir une période'}</button>}</div>
    <div className="bill-grid">
      <Field label="Client final" maxLength={200} value={line.final_client} onChange={value=>onChange({final_client:value})}/>
      <Field label="Ville" maxLength={200} value={line.city} onChange={value=>onChange({city:value})}/>
      <Field label="Deux premiers chiffres du code postal" placeholder="77" maxLength={2} inputMode="numeric" pattern="[0-9]{2}"
        value={line.postal_prefix} onChange={value=>onChange({postal_prefix:value})}/>
    </div>
  </section>;
}

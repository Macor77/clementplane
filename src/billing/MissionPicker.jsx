import {useState} from 'react';
import {sameMissionCustomer} from '../../services/billing/mission-customer.mjs';
import {displayDate,money} from '../../services/billing/display.mjs';

const key=m=>m.origin+'/'+m.mission_id;
const normalize=text=>(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr');
export default function MissionPicker({missions,linked,onAdd,picked,checked,onCheck,selectionBar,pendingWarning}){
  const [from,setFrom]=useState(''),[until,setUntil]=useState(''),[org,setOrg]=useState(''),[name,setName]=useState('');
  const clients=[...new Set(missions.map(m=>m.customer_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
  const visible=missions.filter(m=>(!org||org===m.customer_name)&&normalize(m.title).includes(normalize(name))&&
    (!from||(m.last_day||m.day)>=from)&&(!until||(m.day&&m.day<=until))).sort((a,b)=>(b.day||'').localeCompare(a.day||''));
  const compatible=sameMissionCustomer([...linked,...picked]);
  const count=picked.length;
  const payer=compatible&&picked[0]?.customer_name;
  return <div className="bill-picker">
    <div className="bill-filters"><label>Nom de la mission<input type="search" value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>OF ou client<select aria-label="OF ou client" value={org} onChange={e=>setOrg(e.target.value)}><option value="">Tous</option>{clients.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Du<input type="date" value={from} max={until||undefined} onChange={e=>setFrom(e.target.value)}/></label>
      <label>Au<input type="date" value={until} min={from||undefined} onChange={e=>setUntil(e.target.value)}/></label></div>
    <div ref={selectionBar} tabIndex={-1} className={'bill-session-action'+(count?' has-selection':'')}>
      <div aria-live="polite">
        {count>0&&<strong>{count} {count>1?'sessions cochées':'session cochée'}{payer&&' · '+payer}</strong>}
        {!compatible&&<p>Ces sessions concernent plusieurs clients. Regroupe les sessions d’un même client sur cette facture.</p>}
        {pendingWarning&&<p role="alert">Ajoute les sessions cochées à la facture ou efface la sélection pour continuer.</p>}
      </div>
      <button type="button" className="bill-primary" disabled={!count||!compatible} onClick={()=>onAdd(picked)}>
        Ajouter les sessions sélectionnées ({count})</button>
      {count>0&&<button type="button" className="bill-clear-selection" onClick={()=>onCheck([])}>Effacer la sélection</button>}
    </div>
    {visible.length?<table className="bill-sessions"><thead><tr><th>Session</th><th>OF ou client</th><th>Dates</th><th>Tarif HT</th></tr></thead>
      <tbody>{visible.map(m=><tr key={key(m)}><td><label><input type="checkbox" checked={checked.includes(key(m))}
        onChange={e=>onCheck(e.target.checked?[...checked,key(m)]:checked.filter(k=>k!==key(m)))}/>{m.title}</label></td>
        <td>{m.customer_name}</td><td>{m.day?displayDate(m.day):'À préciser'}{m.last_day&&m.last_day!==m.day?' – '+displayDate(m.last_day):''}</td><td>{money(m.price)}</td></tr>)}</tbody></table>:
      <p>Aucune session disponible pour ces filtres.</p>}
  </div>;
}

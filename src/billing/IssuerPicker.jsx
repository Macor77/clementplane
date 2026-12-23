import {useId} from 'react';
import {issuerLabel} from './client';
import './issuer-picker.css';

export default function IssuerPicker({companies,value,onChange}){
  const id=useId();
  const selected=companies.find(c=>c.id===value);
  return <div data-trainer-filter="" className="bill-issuer">
    <label htmlFor={id}>Entreprise émettrice</label>
    <select id={id} value={value||''} onChange={event=>onChange(event.target.value)}>
      {!value&&<option value="" disabled>Choisis l’entreprise qui facture</option>}
      {companies.map(company=><option key={company.id} value={company.id}>{issuerLabel(company)}</option>)}
    </select>
    {selected?.siren&&<small>SIREN de l’émetteur · {selected.siren}</small>}
  </div>;
}

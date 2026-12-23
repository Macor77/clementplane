import {useState} from 'react';
import {Field} from './forms';
import {durablePilot} from './config';

export default function CustomerContacts({contacts,onChange}){
  const [keys,setKeys]=useState(()=>contacts.map(()=>crypto.randomUUID()));
  function update(index,patch){onChange(contacts.map((c,i)=>i===index?{...c,...patch}:c));}
  return <section className="bill-setting-section"><h3>Autres contacts du client</h3>
    {contacts.map((c,i)=><fieldset className="bill-line" key={keys[i]}><legend>Contact {i+1}</legend>
      <div className="bill-settings-grid">{[['first','Prénom'],['last','Nom'],['job','Fonction'],['phone','Téléphone'],['email','E-mail du contact']].map(([key,title])=>
        <Field key={key} label={title} type={key==='email'?'email':key==='phone'?'tel':'text'} maxLength={254} value={c[key]}
          onChange={v=>update(i,{[key]:v,...(key==='email'?{invoice_mail:false}:{})})}/>)}</div>
      {!durablePilot&&<label className="bill-check"><input type="checkbox" checked={!!c.invoice_mail} disabled={!c.email?.trim()}
        onChange={e=>update(i,{invoice_mail:e.target.checked})}/>Ce contact peut recevoir les factures par e-mail</label>}
      <button type="button" onClick={()=>{onChange(contacts.filter((_,n)=>n!==i));setKeys(keys.filter((_,n)=>n!==i));}}>Retirer ce contact</button>
    </fieldset>)}
    <button type="button" disabled={contacts.length>=30} onClick={()=>{onChange([...contacts,{}]);setKeys([...keys,crypto.randomUUID()]);}}>Ajouter un contact</button>
  </section>;
}

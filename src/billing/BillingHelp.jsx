import {useId,useState} from 'react';

export default function BillingHelp({label,children}){
  const [open,setOpen]=useState(false),id=useId();
  return <div className="bill-explainer"><button type="button" aria-label={'Aide · '+label} aria-controls={id} aria-expanded={open}
    onClick={()=>setOpen(!open)}>?</button><p id={id} hidden={!open}>{children}</p></div>;
}

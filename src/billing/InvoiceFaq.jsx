import {useEffect,useRef} from 'react';
import {Link,useLocation} from 'react-router-dom';
import article from './einvoiceArticle.html?raw';
import './einvoiceArticle.css';
import {durablePilot} from './config';

// Only a static, versioned article is embedded. No query or account data enters the HTML.
const copy={__html:article};

export default function InvoiceFaq(){
  const {hash,state,key}=useLocation();
  const entry=useRef(null);
  const from=state?.billingCompany;
  const returnTo='/formateur/facturation/parametres'+(typeof from==='string'?'?emetteur='+encodeURIComponent(from):'')+'#transmission';
  useEffect(()=>{
    if(durablePilot||hash!=='#facturation-electronique')return;
    const node=entry.current;
    node.open=true;
    const frame=requestAnimationFrame(()=>{
      node.querySelector('summary').focus({preventScroll:true});
      node.scrollIntoView({block:'start'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[hash,key]);
  if(durablePilot)return null;
  const back=<Link className="fe-return" to={returnTo} replace={Boolean(from)}>← Retour au choix de transmission</Link>;
  return <details ref={entry} className="discover-faq fe-entry" id="facturation-electronique">
    <summary><span>Facturation électronique · Quelle plateforme choisir ?</span><small>Guide pratique</small></summary>
    {from&&back}
    <div className="fe-copy" dangerouslySetInnerHTML={copy}/>
    {from&&back}
  </details>;
}

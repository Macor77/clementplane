import {useState} from 'react';
import {Navigate,useLocation} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {Field} from './forms';
import {formSaved} from './client';
import {readEnrollment} from './usePilotAccess';
import {checkBillingAction,useBillingSignal} from './useBillingSignal';
import {useOperation} from './useOperation';

function validSiren(value){
  if(!/^\d{9}$/.test(value)||value==='000000000')return false;
  const sum=[...value].reduce((total,digit,index)=>{
    const n=Number(digit)*(index%2?2:1);
    return total+(n>9?n-9:n);
  },0);
  return sum%10===0;
}

export default function EnrollmentForm({enrollment,onSubmitted}){
  const location=useLocation(),screenSignal=useBillingSignal(location);
  const [draft,setDraft]=useState(null);
  const op=useOperation();
  const pending=enrollment.state==='pending';
  const values=draft??enrollment;
  const change=key=>value=>setDraft({...values,[key]:value});
  const home='/formateur/facturation';
  if(location.pathname!==home||location.search||location.hash)return <Navigate replace to={home}/>;

  function submit(event){
    event.preventDefault();
    const form=event.currentTarget;
    op.run(async()=>{
      const {account_id,trainer_id}=enrollment;
      const siren=(values.siren??'').replace(/\s/g,'');
      const legal_name=values.legal_name?.trim(),address=values.address?.trim();
      if(!validSiren(siren))throw Error('Vérifie les 9 chiffres du SIREN de ton entreprise.');
      if(!legal_name||!address)throw Error('Indique le nom officiel et l’adresse complète de ton entreprise.');
      const signal=screenSignal();
      const controller=new AbortController();
      const stop=()=>controller.abort();
      const timeout=setTimeout(stop,12000);
      signal.addEventListener('abort',stop,{once:true});
      let saved;
      try{
        const response=await supabase.rpc('trainer_billing_enrollment',{
          p_action:'submit',p_args:{account_id,trainer_id,siren,legal_name,address},
        }).abortSignal(controller.signal);
        saved=readEnrollment(response,account_id,trainer_id);
      }catch{ /* Do not show raw server details or infer whether a SIREN exists. */ }
      finally{
        clearTimeout(timeout);
        signal.removeEventListener('abort',stop);
      }
      checkBillingAction(signal);
      if(saved?.state!=='pending'||saved.siren!==siren||saved.legal_name!==legal_name||saved.address!==address)
        throw Error('Enregistrement non confirmé. Vérifie ta demande avant de réessayer.');
      onSubmitted(saved);
      setDraft(null);
      formSaved(form);
    });
  }

  return <section className="billing" style={{maxWidth:620}}>
    <header>
      <h1>Identifier mon entreprise</h1>
      <p>Indique l’entreprise qui émettra tes factures. Nous vérifierons que tu peux facturer en son nom avant d’ouvrir ton accès.</p>
    </header>
    <form className="bill-card" autoComplete="off" onSubmit={submit}>
      {pending&&<div className="bill-help">
        <strong role="status">En attente de validation</strong>
        <p>Ta demande est enregistrée. Tu peux encore la corriger. Aucune facture ne peut être émise pour le moment.</p>
      </div>}
      <fieldset className="bill-fields" disabled={op.busy}>
        <Field label="SIREN" value={values.siren} onChange={change('siren')} required
          inputMode="numeric" maxLength={18} aria-describedby="siren-help"/>
        <small id="siren-help">Les 9 premiers chiffres de ton SIRET.</small>
        <Field label="Dénomination" value={values.legal_name} onChange={change('legal_name')} required
          maxLength={250} aria-describedby="name-help"/>
        <small id="name-help">Indique le nom officiel de ton entreprise. En entreprise individuelle, renseigne ton prénom et ton nom.</small>
        <Field label="Adresse" value={values.address} onChange={change('address')} multiline required
          maxLength={500} placeholder="Rue, code postal, ville et pays"/>
      </fieldset>
      {op.feedback}
      <div className="bill-tools">
        <button type="submit" className="bill-primary" disabled={op.busy||(pending&&!draft)}>
          {op.busy?'Enregistrement…':pending?'Mettre à jour ma demande':'Enregistrer ma demande'}
        </button>
      </div>
      <small>Utilise uniquement tes coordonnées professionnelles. Pour toute question, contacte <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>.</small>
    </form>
  </section>;
}

import {directoryLabel} from '../../services/billing/directory-view.mjs';

function unavailable(reason){
  if(reason==='scope')return 'La fiche ou tes droits ont changé. Vérifie le client et recharge sa fiche.';
  if(reason==='limit')return 'Trop de consultations rapprochées. Attends une minute avant de réessayer.';
  return 'Lecture interrompue. La disponibilité des adresses reste à vérifier.';
}

export default function ExampleDirectory({customer,lookup,busy,choice,onChoose,onRetry}){
  const {mode,result,pending,retry}=lookup;
  const {siren,id}=customer;
  const addresses=result?.addresses||[];
  const saved=choice?.siren===siren&&choice.customer_id===id?choice.address:null;
  const valid=saved&&addresses.includes(saved);
  const live=mode==='public';
  return <section className="bill-directory bill-directory-example" aria-label="Annuaire de l’exemple public">
    <strong>SUPER PDP · SIREN {siren}</strong>
    <p>{!mode?'Consultation réservée à la fiche d’entreprise enregistrée dans la recette locale.':
      live?'Lecture en ligne · Seul le SIREN public de SUPER PDP sera envoyé à son annuaire.':
      'Exemple enregistré le 18 décembre 2026 · Aucune consultation en ligne.'}</p>
    {mode&&<button type="button" disabled={busy||pending} onClick={()=>{onRetry?.();retry();}}>
      {pending?'Consultation en cours…':live?'Consulter l’annuaire en ligne':'Consulter les adresses de l’exemple'}
    </button>}
    {result?.failed?<p role="alert">{unavailable(result.reason)}</p>:result&&<>
      <p role="status">{addresses.length===0?'Aucune adresse active trouvée.':addresses.length===1?
        'Une adresse active.':addresses.length+' adresses actives. Vérifie avec le client laquelle utiliser.'}</p>
      {addresses.length>0&&(onChoose?
        <fieldset className="bill-directory-options"><legend>Adresse de cette facture</legend>
          {addresses.map(address=><label key={address} className="bill-directory-option">
            <input type="radio" name="example-route" value={address} disabled={busy} checked={saved===address}
              onChange={()=>onChoose({customer_id:id,siren,address})}/>
            <span>{directoryLabel(siren,address)}<small>{address}</small></span>
          </label>)}
        </fieldset>:
        <ul className="bill-directory-list">{addresses.map(address=><li key={address}>
          {directoryLabel(siren,address)}<small>{address}</small>
        </li>)}</ul>)}
    </>}
    {choice&&onChoose&&<div>
      {!valid&&<p role={result&&!result.failed?'alert':'status'}>Adresse du brouillon à vérifier · {choice.address}</p>}
      <button type="button" disabled={busy} onClick={()=>onChoose(undefined)}>Retirer le choix du brouillon</button>
    </div>}
    <small>{onChoose?'Le choix est enregistré avec ce brouillon. Aucune émission pour cet exemple.':
      'Tu choisiras l’adresse sur chaque facture. Cette consultation laisse la fiche inchangée.'}</small>
  </section>;
}
